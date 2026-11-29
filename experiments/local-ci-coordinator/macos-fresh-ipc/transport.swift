import Darwin
import Dispatch
import Foundation

struct Deadline {
    private let end: UInt64

    init(milliseconds: UInt64) {
        end = DispatchTime.now().uptimeNanoseconds + milliseconds * 1_000_000
    }

    func remaining() throws -> Int32 {
        let now = DispatchTime.now().uptimeNanoseconds
        try require(now < end)
        return Int32((end - now + 999_999) / 1_000_000)
    }
}

func waitFD(_ fd: Int32, _ events: Int16, _ deadline: Deadline) throws {
    while true {
        var poller = pollfd(fd: fd, events: events, revents: 0)
        let result = Darwin.poll(&poller, 1, try deadline.remaining())
        if result < 0 && errno == EINTR { continue }
        try require(result == 1 && (poller.revents & Int16(POLLNVAL)) == 0 &&
                    (poller.revents & (events | Int16(POLLHUP) | Int16(POLLERR))) != 0)
        _ = try deadline.remaining()
        return
    }
}

private func descriptorFlags(_ fd: Int32) throws {
    let fileMode = fcntl(fd, F_GETFL)
    let descriptorMode = fcntl(fd, F_GETFD)
    try require(fileMode >= 0 && descriptorMode >= 0 &&
                fcntl(fd, F_SETFL, fileMode | O_NONBLOCK) == 0 &&
                fcntl(fd, F_SETFD, descriptorMode | FD_CLOEXEC) == 0)
    var noSigPipe: Int32 = 1
    try require(setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &noSigPipe, socklen_t(MemoryLayout<Int32>.size)) == 0)
}

func readFrame(_ fd: Int32, max limit: Int, deadline: Deadline) throws -> Data {
    var frame = Data()
    var chunk = [UInt8](repeating: 0, count: 1024)
    while true {
        try waitFD(fd, Int16(POLLIN), deadline)
        let count = chunk.withUnsafeMutableBytes { Darwin.read(fd, $0.baseAddress, $0.count) }
        if count == 0 { try require(!frame.isEmpty); return frame }
        if count < 0 && (errno == EINTR || errno == EAGAIN || errno == EWOULDBLOCK) { continue }
        try require(count > 0 && frame.count + count <= limit)
        frame.append(contentsOf: chunk.prefix(count))
    }
}

func writeFrame(_ frame: Data, to fd: Int32, deadline: Deadline) throws {
    var written = 0
    while written < frame.count {
        try waitFD(fd, Int16(POLLOUT), deadline)
        let count = frame.withUnsafeBytes { buffer in
            Darwin.write(fd, buffer.baseAddress?.advanced(by: written), buffer.count - written)
        }
        if count < 0 && (errno == EINTR || errno == EAGAIN || errno == EWOULDBLOCK) { continue }
        try require(count > 0)
        written += count
    }
    try require(shutdown(fd, SHUT_WR) == 0)
}

private func address(_ path: String) throws -> sockaddr_un {
    var addr = sockaddr_un()
    let pathBytes = Array(path.utf8)
    try require(!pathBytes.isEmpty && !pathBytes.contains(0) && pathBytes.count < MemoryLayout.size(ofValue: addr.sun_path))
    addr.sun_len = UInt8(MemoryLayout<sockaddr_un>.size)
    addr.sun_family = sa_family_t(AF_UNIX)
    withUnsafeMutableBytes(of: &addr.sun_path) { target in
        for (index, byte) in pathBytes.enumerated() { target[index] = byte }
    }
    return addr
}

func requirePeer(_ fd: Int32, _ uid: uid_t) throws {
    var effectiveUID: uid_t = 0
    var effectiveGID: gid_t = 0
    try require(getpeereid(fd, &effectiveUID, &effectiveGID) == 0 && effectiveUID == uid && uid != 0)
}

func connectPinned(_ path: String, uid: uid_t, deadline: Deadline, check: () throws -> [FileIdentity]) throws -> Int32 {
    let before = try check()
    var addr = try address(path)
    let fd = socket(AF_UNIX, SOCK_STREAM, 0)
    try require(fd >= 0)
    do {
        try descriptorFlags(fd)
        _ = try deadline.remaining()
        let size = socklen_t(addr.sun_len)
        let outcome = withUnsafePointer(to: &addr) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.connect(fd, $0, size)
            }
        }
        if outcome != 0 {
            try require(errno == EINPROGRESS || errno == EINTR)
            try waitFD(fd, Int16(POLLOUT), deadline)
            var error: Int32 = 0
            var size = socklen_t(MemoryLayout<Int32>.size)
            try require(getsockopt(fd, SOL_SOCKET, SO_ERROR, &error, &size) == 0 && error == 0)
        }
        try requirePeer(fd, uid)
        try require(try check() == before)
        return fd
    } catch {
        close(fd)
        throw error
    }
}

func clientControlFD(peerUID: uid_t) throws -> Int32 {
    let fd: Int32 = 3
    var local = sockaddr_storage()
    var distant = sockaddr_storage()
    var localSize = socklen_t(MemoryLayout<sockaddr_storage>.size)
    var distantSize = localSize
    var type: Int32 = 0
    var typeSize = socklen_t(MemoryLayout<Int32>.size)
    let hasLocal = withUnsafeMutablePointer(to: &local) {
        $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(fd, $0, &localSize) } == 0
    }
    let hasPeer = withUnsafeMutablePointer(to: &distant) {
        $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { getpeername(fd, $0, &distantSize) } == 0
    }
    try require(hasLocal && hasPeer && local.ss_family == sa_family_t(AF_UNIX) &&
                distant.ss_family == sa_family_t(AF_UNIX) &&
                getsockopt(fd, SOL_SOCKET, SO_TYPE, &type, &typeSize) == 0 && type == SOCK_STREAM)
    try requirePeer(fd, peerUID)
    try descriptorFlags(fd)
    return fd
}

func listenPinned(_ policy: IPCPolicy) throws -> (Int32, [FileIdentity], FileIdentity) {
    let parent = try policy.frontDirectoryIdentity()
    var existing = stat()
    try require(lstat(frontSocket, &existing) != 0 && errno == ENOENT)
    var addr = try address(frontSocket)
    let fd = socket(AF_UNIX, SOCK_STREAM, 0)
    try require(fd >= 0)
    do {
        try descriptorFlags(fd)
        umask(0o177)
        let size = socklen_t(addr.sun_len)
        let bound = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.bind(fd, $0, size) }
        }
        try require(bound == 0)
        let initial = try statPath(frontSocket, type: mode_t(S_IFSOCK), uid: policy.owner, gid: policy.group, mode: 0o600)
        try require(try policy.frontDirectoryIdentity() == parent)
        try require(Darwin.listen(fd, 4) == 0 && chmod(frontSocket, 0o660) == 0)
        let exposed = try statPath(frontSocket, type: mode_t(S_IFSOCK), uid: policy.owner, gid: policy.group, mode: 0o660)
        try require(initial.device == exposed.device && initial.inode == exposed.inode && initial.acl == exposed.acl)
        try require(try policy.frontDirectoryIdentity() == parent)
        return (fd, parent, exposed)
    } catch {
        close(fd)
        throw error
    }
}

func acceptPinned(_ listener: Int32, policy: IPCPolicy, parent: [FileIdentity], identity: FileIdentity) throws -> Int32? {
    let fd = Darwin.accept(listener, nil, nil)
    if fd < 0 && (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR) { return nil }
    try require(fd >= 0)
    do {
        try descriptorFlags(fd)
        try requirePeer(fd, policy.relay)
        try require(try policy.frontDirectoryIdentity() == parent)
        try require(try statPath(frontSocket, type: mode_t(S_IFSOCK), uid: policy.owner, gid: policy.group, mode: 0o660) == identity)
        return fd
    } catch {
        close(fd)
        return nil
    }
}
