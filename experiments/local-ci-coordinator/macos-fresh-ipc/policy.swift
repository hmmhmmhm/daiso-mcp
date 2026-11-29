import CoreFoundation
import CryptoKit
import Darwin
import Foundation

enum FreshIPCFailure: Error { case closed }

let install = "/Library/Application Support/CandidateFreshIntake"
let executablePath = install + "/bin/fresh-ipc"
let frontDirectory = install + "/front"
let frontSocket = frontDirectory + "/owner-bridge.sock"

#if HOSTED_IPC_DIAGNOSTICS
struct HostedIPCCheckFailure: Error {
    let file: String
    let line: Int
}

func require(_ condition: Bool, file: StaticString = #fileID, line: Int = #line) throws {
    if !condition {
        let basename = file.description.split(separator: "/").last.map(String.init)
        let recognized = ["main.swift", "policy.swift", "transport.swift"]
        throw HostedIPCCheckFailure(file: basename.flatMap { recognized.contains($0) ? $0 : nil } ?? "fixture", line: line)
    }
}
#else
func require(_ condition: Bool) throws {
    if !condition { throw FreshIPCFailure.closed }
}
#endif

struct FileIdentity: Equatable {
    let device: dev_t
    let inode: ino_t
    let uid: uid_t
    let gid: gid_t
    let mode: mode_t
    let links: nlink_t?
    let acl: Data?

    init(_ value: stat, acl: Data?) {
        device = value.st_dev
        inode = value.st_ino
        uid = value.st_uid
        gid = value.st_gid
        mode = value.st_mode
        // Directory entry counts can change on bind without replacing the directory.
        links = (value.st_mode & mode_t(S_IFMT)) == mode_t(S_IFDIR) ? nil : value.st_nlink
        self.acl = acl
    }
}

private func denyOnlyACL(_ path: String) throws -> Data? {
    errno = 0
    guard let acl = acl_get_link_np(path, ACL_TYPE_EXTENDED) else {
        // Darwin reports an absent extended ACL as ENOENT. The caller checks
        // that the same non-symlink inode still exists after this query.
        try require(errno == ENOENT)
        return nil
    }
    defer { acl_free(UnsafeMutableRawPointer(acl)) }
    var entry: acl_entry_t?
    try require(acl_get_entry(acl, Int32(ACL_FIRST_ENTRY.rawValue), &entry) == 0)
    repeat {
        guard let currentEntry = entry else { throw FreshIPCFailure.closed }
        var tag = ACL_UNDEFINED_TAG
        try require(acl_get_tag_type(currentEntry, &tag) == 0 && tag == ACL_EXTENDED_DENY)
        entry = nil
        errno = 0
        if acl_get_entry(acl, Int32(ACL_NEXT_ENTRY.rawValue), &entry) != 0 {
            try require(errno == EINVAL)
            let size = acl_size(acl)
            try require(size > 0 && size <= 8192)
            var bytes = Data(count: size)
            let copied = bytes.withUnsafeMutableBytes { buffer -> Int in
                guard let start = buffer.baseAddress else { return -1 }
                return acl_copy_ext(start, acl, size)
            }
            try require(copied == size)
            return bytes
        }
    } while true
}

func statPath(_ path: String, type: mode_t, uid: uid_t, gid: gid_t? = nil, mode: mode_t? = nil) throws -> FileIdentity {
    var first = stat()
    try require(lstat(path, &first) == 0 && first.st_uid == uid && (first.st_mode & mode_t(S_IFMT)) == type)
    if let gid { try require(first.st_gid == gid) }
    if let mode { try require((first.st_mode & 0o7777) == mode) }
    else { try require((first.st_mode & 0o022) == 0) }
    if type != mode_t(S_IFDIR) { try require(first.st_nlink == 1) }
    let acl = try denyOnlyACL(path)
    var after = stat()
    try require(lstat(path, &after) == 0)
    let identity = FileIdentity(after, acl: acl)
    try require(FileIdentity(first, acl: acl) == identity)
    try require(try denyOnlyACL(path) == acl)
    try require(lstat(path, &after) == 0 && FileIdentity(after, acl: acl) == identity)
    return identity
}

func directoryChain(_ path: String, from serviceHome: String? = nil, uid: uid_t = 0) throws -> [FileIdentity] {
    guard let canonical = realpath(path, nil) else { throw FreshIPCFailure.closed }
    defer { free(canonical) }
    try require(String(cString: canonical) == path)
    var prefix = ""
    return try path.split(separator: "/").map { part in
        prefix += "/" + String(part)
        let privatePath = serviceHome.map { prefix == $0 || prefix.hasPrefix($0 + "/") } ?? false
        return try statPath(prefix, type: mode_t(S_IFDIR), uid: privatePath ? uid : 0,
                            mode: prefix == serviceHome ? 0o700 : nil)
    }
}

private func publicFile(_ path: String) throws -> [String: Any] {
    _ = try directoryChain(install)
    let before = try statPath(path, type: mode_t(S_IFREG), uid: 0)
    let fd = open(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
    try require(fd >= 0)
    defer { close(fd) }
    var opened = stat()
    try require(fstat(fd, &opened) == 0 && FileIdentity(opened, acl: before.acl) == before && opened.st_nlink == 1 &&
                opened.st_size > 0 && opened.st_size <= 8192)
    let bytes = try readFrame(fd, max: 8192, deadline: Deadline(milliseconds: 500))
    var after = stat()
    try require(fstat(fd, &after) == 0 && FileIdentity(after, acl: before.acl) == before &&
                opened.st_mtimespec.tv_sec == after.st_mtimespec.tv_sec &&
                opened.st_mtimespec.tv_nsec == after.st_mtimespec.tv_nsec &&
                opened.st_ctimespec.tv_sec == after.st_ctimespec.tv_sec &&
                opened.st_ctimespec.tv_nsec == after.st_ctimespec.tv_nsec &&
                bytes.count == Int(opened.st_size))
    try require(try statPath(path, type: mode_t(S_IFREG), uid: 0) == before)
    return try jsonObject(bytes)
}

func jsonObject(_ bytes: Data) throws -> [String: Any] {
    try require(String(data: bytes, encoding: .utf8) != nil)
    guard let result = try JSONSerialization.jsonObject(with: bytes) as? [String: Any] else {
        throw FreshIPCFailure.closed
    }
    return result
}

func integer(_ value: Any?) -> Int64? {
    guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
          number.doubleValue >= 0 && number.doubleValue <= 9_007_199_254_740_991,
          Double(number.int64Value) == number.doubleValue else { return nil }
    return number.int64Value
}

private func text(_ value: Any?, _ pattern: String) -> String? {
    guard let value = value as? String, value.utf8.allSatisfy({ $0 < 128 }),
          let match = value.range(of: pattern, options: .regularExpression), match == value.startIndex..<value.endIndex else {
        return nil
    }
    return value
}

private func hex(_ value: String) -> Data? {
    guard text(value, "[a-f0-9]{128}") != nil else { return nil }
    let bytes = Array(value.utf8)
    return Data(stride(from: 0, to: bytes.count, by: 2).map { i in
        let high = bytes[i] < 58 ? bytes[i] - 48 : bytes[i] - 87
        let low = bytes[i + 1] < 58 ? bytes[i + 1] - 48 : bytes[i + 1] - 87
        return high << 4 | low
    })
}

struct IPCPolicy {
    let relay: uid_t
    let owner: uid_t
    let group: gid_t
    let home: String
    let backend: String
    let scope: [String]
    let reservePrincipal: String
    let allocator: Curve25519.Signing.PublicKey
    let recovery: Curve25519.Signing.PublicKey
    let acknowledgement: Curve25519.Signing.PublicKey

    init() throws {
        let fields = try publicFile(install + "/ipc-policy.json")
        guard Set(fields.keys) == Set(["relayUid", "ownerUid", "groupGid", "front", "backend"]),
              let r = integer(fields["relayUid"]), let resolvedRelay = uid_t(exactly: r), resolvedRelay != 0,
              let o = integer(fields["ownerUid"]), let resolvedOwner = uid_t(exactly: o), resolvedOwner != 0,
              let g = integer(fields["groupGid"]), let resolvedGroup = gid_t(exactly: g), resolvedGroup != 0,
              resolvedOwner != resolvedRelay,
              let relayAccount = getpwnam("candidate-relay"), relayAccount.pointee.pw_uid == resolvedRelay,
              let ownerAccount = getpwnam("candidate-owner"), ownerAccount.pointee.pw_uid == resolvedOwner,
              let homePointer = ownerAccount.pointee.pw_dir,
              fields["front"] as? String == frontSocket else { throw FreshIPCFailure.closed }

        let resolvedHome = String(cString: homePointer)
        guard let ipcGroup = getgrnam("candidate-ipc"), ipcGroup.pointee.gr_gid == resolvedGroup else { throw FreshIPCFailure.closed }
        let fixedBackend = resolvedHome + "/Library/Application Support/CandidateFreshIntake/owner.sock"
        try require(fields["backend"] as? String == fixedBackend)
        relay = resolvedRelay
        owner = resolvedOwner
        group = resolvedGroup
        home = resolvedHome
        backend = fixedBackend

        let publicFields = try publicFile(install + "/owner-policy.json")
        let label = "[a-z0-9][a-z0-9._-]{0,127}"
        guard let deployment = text(publicFields["deployment"], label),
              let witness = text(publicFields["witness"], "[a-f0-9]{64}"),
              let epoch = text(publicFields["epoch"], "[a-f0-9-]{36}"),
              let issuer = text(publicFields["issuer"], label),
              publicFields["owner"] as? String == "candidate-owner",
              let principal = text(publicFields["reservePrincipal"], label) else { throw FreshIPCFailure.closed }
        scope = [deployment, witness, epoch, issuer, "candidate-owner"]
        reservePrincipal = principal
        func key(_ name: String) throws -> Data {
            guard let encoded = text(publicFields[name], "[a-zA-Z0-9_-]{42}[AEIMQUYcgkosw048]"),
                  let raw = Data(base64Encoded: encoded.replacingOccurrences(of: "-", with: "+")
                    .replacingOccurrences(of: "_", with: "/") + "="), raw.count == 32 else { throw FreshIPCFailure.closed }
            return raw
        }
        let a = try key("allocatorKey")
        let rKey = try key("recoveryKey")
        let ack = try key("acknowledgementKey")
        try require(a != rKey && a != ack && rKey != ack)
        allocator = try Curve25519.Signing.PublicKey(rawRepresentation: a)
        recovery = try Curve25519.Signing.PublicKey(rawRepresentation: rKey)
        acknowledgement = try Curve25519.Signing.PublicKey(rawRepresentation: ack)
    }

    func frontDirectoryIdentity() throws -> [FileIdentity] {
        let ancestors = try directoryChain(install)
        return ancestors + [try statPath(frontDirectory, type: mode_t(S_IFDIR), uid: owner, gid: group, mode: 0o710)]
    }

    func backendIdentity() throws -> [FileIdentity] {
        let parent = (backend as NSString).deletingLastPathComponent
        let ancestry = try directoryChain(parent, from: home, uid: owner)
        _ = try statPath(parent, type: mode_t(S_IFDIR), uid: owner, mode: 0o700)
        return ancestry + [try statPath(backend, type: mode_t(S_IFSOCK), uid: owner, mode: 0o600)]
    }

    func authenticate(_ bytes: Data) throws {
        let frame = try jsonObject(bytes)
        let canonical = try JSONSerialization.data(withJSONObject: frame, options: [.sortedKeys, .withoutEscapingSlashes])
        try require(bytes == canonical)
        guard Set(frame.keys) == Set(["action", "request"]), let request = frame["request"] as? [String: Any],
              let action = frame["action"] as? String,
              let signatureText = request["signature"] as? String, let signature = hex(signatureText) else {
            throw FreshIPCFailure.closed
        }
        let signable: [Any]
        let verifyingKey: Curve25519.Signing.PublicKey
        let bounds: (Int64, Int64)
        if action == "pre-arm" {
            let checked = try preArmMessage(request)
            (signable, bounds) = checked
            verifyingKey = allocator
        } else if action == "recover" {
            guard Set(request.keys) == Set(["signature", "target", "nonce", "issued", "expires"]),
                  let target = text(request["target"], "[a-f0-9]{64}"),
                  let nonce = text(request["nonce"], "[a-f0-9-]{36}"),
                  let issued = integer(request["issued"]), let expires = integer(request["expires"]) else {
                throw FreshIPCFailure.closed
            }
            signable = (["daiso-fresh-owner-local-recovery-v1"] + scope).map { $0 as Any } + [target, nonce, issued, expires]
            bounds = (issued, expires)
            verifyingKey = recovery
        } else { throw FreshIPCFailure.closed }
        let signed = try JSONSerialization.data(withJSONObject: signable, options: [.withoutEscapingSlashes])
        try require(verifyingKey.isValidSignature(signature, for: signed))
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try require(bounds.0 <= now && now < bounds.1 && bounds.1 - bounds.0 <= 1000)
    }

    func validateReply(_ bytes: Data, for original: Data) throws {
        let reply = try jsonObject(bytes)
        let packet = try jsonObject(original)
        if Set(reply.keys) == Set(["status"]), let status = reply["status"] as? String {
            try require(status == "unknown" || (status == "reconciled" && packet["action"] as? String == "recover"))
            return
        }
        guard packet["action"] as? String == "pre-arm", let request = packet["request"] as? [String: Any],
              Set(reply.keys) == Set(["body", "signature"]), let body = reply["body"] as? String, body.utf8.count <= 2048,
              let signatureText = reply["signature"] as? String, let signature = hex(signatureText),
              acknowledgement.isValidSignature(signature, for: Data(body.utf8)),
              let fields = try JSONSerialization.jsonObject(with: Data(body.utf8)) as? [Any], fields.count == 19,
              fields[0] as? String == "daiso-fresh-http-pre-arm-ack-v1",
              Array(fields[1...5]).compactMap({ $0 as? String }) == scope,
              fields[17] as? String == "historical-arm", fields[18] as? String == "execution-unavailable" else {
            throw FreshIPCFailure.closed
        }
        let (signedRequest, bounds) = try preArmMessage(request)
        let canonical = try JSONSerialization.data(withJSONObject: signedRequest, options: [.withoutEscapingSlashes])
        let requestHash = SHA256.hash(data: canonical).map { String(format: "%02x", $0) }.joined()
        try require(fields[11] as? String == requestHash && integer(fields[13]) == bounds.1)
    }

    private func preArmMessage(_ request: [String: Any]) throws -> ([Any], (Int64, Int64)) {
        guard Set(request.keys) == Set(["reserve", "params", "signature"]),
              let reserve = request["reserve"] as? [String: Any], Set(reserve.keys) == Set(["id", "claims", "mac"]),
              reserve["id"] as? String == reservePrincipal, let claims = reserve["claims"] as? [Any], claims.count == 11,
              claims[0] as? String == scope[2], claims[2] as? String == "ops", claims[6] as? String == "reserve",
              let revision = integer(claims[1]), revision > 0,
              let run = integer(claims[3]), run > 0, let attempt = integer(claims[4]), attempt > 0,
              let ticket = integer(claims[5]), ticket == revision + 1,
              let nonce = text(claims[8], "[a-f0-9-]{36}"),
              let issued = integer(claims[9]), let expires = integer(claims[10]),
              let outcome = text(claims[7], "fresh-http-v5:dtryx/timetable:[a-f0-9-]{36}:[a-f0-9]{64}"),
              let mac = text(reserve["mac"], "[a-f0-9]{64}"),
              let params = request["params"] as? [String: Any], Set(params.keys) == Set(["brandCode", "cinemaCode", "playDate"]),
              let brand = text(params["brandCode"], "[a-z][a-z0-9_-]{0,31}"),
              let cinema = text(params["cinemaCode"], "[0-9]{6}"), let date = text(params["playDate"], "[0-9]{8}") else {
            throw FreshIPCFailure.closed
        }
        let paramsBytes = try JSONSerialization.data(withJSONObject: ["daiso-fresh-http-timetable-params-v1", brand, cinema, date])
        let digest = SHA256.hash(data: paramsBytes).map { String(format: "%02x", $0) }.joined()
        try require(outcome.hasSuffix(":" + digest))
        let normalized: [Any] = [scope[2], revision, "ops", run, attempt, ticket, "reserve", outcome, nonce, issued, expires]
        return ((["daiso-fresh-http-pre-arm-v1"] + scope).map { $0 as Any } + [reservePrincipal, normalized, mac], (issued, expires))
    }
}
