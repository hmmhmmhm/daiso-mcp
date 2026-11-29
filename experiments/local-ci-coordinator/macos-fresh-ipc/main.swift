import Darwin
import Foundation
import MachO

private enum StartupStage: String {
    case invocation, installedBinary, policy, serviceIdentity, backendIdentity, frontendListen, frontendAccept, client
}

private func stage<T>(_ name: StartupStage, _ operation: () throws -> T) rethrows -> T {
    #if HOSTED_IPC_DIAGNOSTICS
    do { return try operation() }
    catch {
        let check = error as? HostedIPCCheckFailure
        let point = check.map { " \($0.file):\($0.line)" } ?? ""
        FileHandle.standardError.write(Data("ipc-stage=\(name.rawValue)\(point)\n".utf8))
        throw error
    }
    #else
    return try operation()
    #endif
}

private func requireInstalledBinary() throws {
    var bytes = [CChar](repeating: 0, count: 4096)
    var length = UInt32(bytes.count)
    let result = bytes.withUnsafeMutableBufferPointer { _NSGetExecutablePath($0.baseAddress!, &length) }
    try require(result == 0 && String(cString: bytes) == executablePath)
    _ = try directoryChain(install + "/bin")
    let identity = try statPath(executablePath, type: mode_t(S_IFREG), uid: 0)
    try require(identity.links == 1 && (identity.mode & 0o6000) == 0)
}

private func frontend(_ policy: IPCPolicy) throws -> [FileIdentity] {
    let parent = try policy.frontDirectoryIdentity()
    return parent + [try statPath(frontSocket, type: mode_t(S_IFSOCK), uid: policy.owner, gid: policy.group, mode: 0o660)]
}

private func client(_ policy: IPCPolicy) throws {
    try require(getuid() == policy.relay && geteuid() == policy.relay)
    let fd = try clientControlFD(peerUID: policy.relay)
    defer { close(fd) }
    let deadline = Deadline(milliseconds: 6000)
    let request = try readFrame(fd, max: 4096, deadline: deadline)
    try policy.authenticate(request)
    let owner = try connectPinned(frontSocket, uid: policy.owner, deadline: deadline) { try frontend(policy) }
    defer { close(owner) }
    try writeFrame(request, to: owner, deadline: deadline)
    let reply = try readFrame(owner, max: 4096, deadline: deadline)
    try policy.validateReply(reply, for: request)
    try writeFrame(reply, to: fd, deadline: deadline)
}

private func relayOne(_ fd: Int32, _ policy: IPCPolicy) throws {
    let deadline = Deadline(milliseconds: 6000)
    let request = try readFrame(fd, max: 4096, deadline: deadline)
    try policy.authenticate(request)
    let backend = try connectPinned(policy.backend, uid: policy.owner, deadline: deadline) { try policy.backendIdentity() }
    defer { close(backend) }
    try writeFrame(request, to: backend, deadline: deadline)
    let reply = try readFrame(backend, max: 4096, deadline: deadline)
    try policy.validateReply(reply, for: request)
    try writeFrame(reply, to: fd, deadline: deadline)
}

private func serve(_ policy: IPCPolicy) throws {
    try stage(.serviceIdentity) {
        try require(getuid() == policy.owner && geteuid() == policy.owner && getegid() == policy.group)
    }
    _ = try stage(.backendIdentity) { try policy.backendIdentity() }
    let (listener, parent, identity) = try stage(.frontendListen) { try listenPinned(policy) }
    defer { close(listener) }
    while true {
        var descriptor = pollfd(fd: listener, events: Int16(POLLIN), revents: 0)
        let ready = poll(&descriptor, 1, -1)
        if ready < 0 && errno == EINTR { continue }
        let accepted = try stage(.frontendAccept) {
            try require(ready == 1 && (descriptor.revents & Int16(POLLIN)) != 0)
            return try acceptPinned(listener, policy: policy, parent: parent, identity: identity)
        }
        if let peer = accepted {
            do { try relayOne(peer, policy) } catch { /* Incomplete exchange remains unknown. */ }
            close(peer)
        }
    }
}

do {
    try stage(.invocation) { try require(CommandLine.arguments.count == 2) }
    try stage(.installedBinary) { try requireInstalledBinary() }
    let mode = CommandLine.arguments[1]
    let policy = try stage(.policy) { try IPCPolicy() }
    if mode == "client" { try stage(.client) { try client(policy) } }
    else if mode == "serve" { try serve(policy) }
    else { throw FreshIPCFailure.closed }
} catch {
    FileHandle.standardError.write(Data("Fresh IPC unavailable\n".utf8))
    exit(1)
}
