import Darwin
import Foundation

private func checkFailure(_ operation: () throws -> Void) throws {
    do { try operation() }
    catch FreshIPCFailure.closed { return }
    throw TestFailure.expectedRejection
}

private enum TestFailure: Error {
    case expectedRejection
}

private func withControlFD(_ source: Int32, _ exercise: () throws -> Void) throws {
    let fixed: Int32 = 3
    if source == fixed { try exercise(); return }
    let originalFlags = fcntl(fixed, F_GETFD)
    let original = originalFlags >= 0 ? fcntl(fixed, F_DUPFD_CLOEXEC, 4) : -1
    try require(originalFlags < 0 || original >= 0)
    defer {
        if original >= 0 {
            _ = dup2(original, fixed)
            _ = fcntl(fixed, F_SETFD, originalFlags)
            close(original)
        } else { close(fixed) }
    }
    try require(dup2(source, fixed) == fixed)
    try exercise()
}

private func kernelPeerFixture() throws {
    var template = Array("/tmp/fresh-ipc.XXXXXX".utf8CString)
    let directory = template.withUnsafeMutableBufferPointer { buffer -> String? in
        guard let base = buffer.baseAddress, let value = mkdtemp(base) else { return nil }
        return String(cString: value)
    }
    guard let directory else { throw FreshIPCFailure.closed }
    defer { rmdir(directory) }
    let child = directory + "/child"
    let retained = directory + "/retained"
    try require(mkdir(child, 0o700) == 0)
    defer { rmdir(child); rmdir(retained) }
    let original = try statPath(child, type: mode_t(S_IFDIR), uid: geteuid(), mode: 0o700)
    try require(rename(child, retained) == 0 && mkdir(child, 0o700) == 0)
    try require(try statPath(child, type: mode_t(S_IFDIR), uid: geteuid(), mode: 0o700) != original)
    try require(chmod(child, 0o720) == 0)
    try checkFailure { _ = try statPath(child, type: mode_t(S_IFDIR), uid: geteuid(), mode: 0o700) }
    let parent = try statPath(directory, type: mode_t(S_IFDIR), uid: geteuid(), mode: 0o700)
    let path = directory + "/s"
    defer { unlink(path) }

    let listener = socket(AF_UNIX, SOCK_STREAM, 0)
    try require(listener >= 0)
    defer { close(listener) }
    var addr = sockaddr_un()
    addr.sun_len = UInt8(MemoryLayout<sockaddr_un>.size)
    addr.sun_family = sa_family_t(AF_UNIX)
    let size = socklen_t(addr.sun_len)
    withUnsafeMutableBytes(of: &addr.sun_path) { destination in
        for (index, byte) in path.utf8.enumerated() { destination[index] = byte }
    }
    let bound = withUnsafePointer(to: &addr) { pointer in
        pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.bind(listener, $0, size) }
    }
    try require(bound == 0 && listen(listener, 1) == 0)
    try require(try statPath(directory, type: mode_t(S_IFDIR), uid: geteuid(), mode: 0o700) == parent)
    let peer = try connectPinned(path, uid: geteuid(), deadline: Deadline(milliseconds: 100)) {
        [try statPath(path, type: mode_t(S_IFSOCK), uid: geteuid())]
    }
    defer { close(peer) }
    let accepted = accept(listener, nil, nil)
    try require(accepted >= 0)
    defer { close(accepted) }
    try requirePeer(accepted, geteuid())
    try checkFailure { try requirePeer(accepted, geteuid() == 1 ? 2 : 1) }
    try withControlFD(accepted) {
        try require(try clientControlFD(peerUID: geteuid()) == 3)
        try checkFailure { _ = try clientControlFD(peerUID: geteuid() == 1 ? 2 : 1) }
    }
    let ordinary = open("/dev/null", O_RDWR | O_CLOEXEC)
    try require(ordinary >= 0)
    defer { close(ordinary) }
    try withControlFD(ordinary) {
        try checkFailure { _ = try clientControlFD(peerUID: geteuid()) }
    }
    try withControlFD(listener) {
        try checkFailure { _ = try clientControlFD(peerUID: geteuid()) }
    }

    let request = Data("signed-request-fixture".utf8)
    try writeFrame(request, to: peer, deadline: Deadline(milliseconds: 100))
    let read = try readFrame(accepted, max: 4096, deadline: Deadline(milliseconds: 100))
    try require(read == request)
    let response = Data("response-fixture".utf8)
    try writeFrame(response, to: accepted, deadline: Deadline(milliseconds: 100))
    let returned = try readFrame(peer, max: 4096, deadline: Deadline(milliseconds: 100))
    try require(returned == response)
    let link = path + "-alias"
    try require(symlink(path, link) == 0)
    defer { unlink(link) }
    try checkFailure { _ = try statPath(link, type: mode_t(S_IFSOCK), uid: geteuid()) }
}

private func boundFixture() throws {
    var pair = [Int32](repeating: -1, count: 2)
    let paired = pair.withUnsafeMutableBufferPointer { socketpair(AF_UNIX, SOCK_STREAM, 0, $0.baseAddress!) }
    try require(paired == 0)
    defer { pair.forEach { close($0) } }
    try checkFailure { _ = try readFrame(pair[0], max: 4, deadline: Deadline(milliseconds: 20)) }
    try writeFrame(Data("too long".utf8), to: pair[1], deadline: Deadline(milliseconds: 100))
    try checkFailure { _ = try readFrame(pair[0], max: 4, deadline: Deadline(milliseconds: 100)) }
}

@main struct FreshIPCTransportTests {
    static func main() throws {
        try require(geteuid() != 0)
        if CommandLine.arguments == [CommandLine.arguments[0], "reject-other-uid"] {
            let policy = try IPCPolicy()
            try require(geteuid() == policy.relay && policy.relay != policy.owner)
            let check = {
                try policy.frontDirectoryIdentity() +
                    [statPath(frontSocket, type: mode_t(S_IFSOCK), uid: policy.owner, gid: policy.group, mode: 0o660)]
            }
            let accepted = try connectPinned(frontSocket, uid: policy.owner, deadline: Deadline(milliseconds: 1000), check: check)
            close(accepted)
            // The path check still pins the real owner. Only the expected kernel peer is wrong.
            try checkFailure {
                let fd = try connectPinned(frontSocket, uid: policy.relay, deadline: Deadline(milliseconds: 1000), check: check)
                close(fd)
            }
            return
        }
        try require(CommandLine.arguments.count == 1)
        try kernelPeerFixture()
        try boundFixture()
    }
}
