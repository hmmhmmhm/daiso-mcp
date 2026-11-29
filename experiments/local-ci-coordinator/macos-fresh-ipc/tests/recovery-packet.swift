import CryptoKit
import Foundation

// Public deterministic fixture material. Never use these keys outside this test.
func key(_ byte: UInt8) throws -> Curve25519.Signing.PrivateKey {
    try Curve25519.Signing.PrivateKey(rawRepresentation: Data(repeating: byte, count: 32))
}

func encode(_ value: Any) throws -> Data {
    try JSONSerialization.data(withJSONObject: value, options: [.sortedKeys, .withoutEscapingSlashes])
}

let witness = String(repeating: "a", count: 64)
let epoch = "00000000-0000-0000-0000-000000000001"
let scope = ["candidate", witness, epoch, "candidate-issuer", "candidate-owner"]
if CommandLine.arguments == [CommandLine.arguments[0], "keys"] {
    func publicKey(_ byte: UInt8) throws -> String {
        try key(byte).publicKey.rawRepresentation.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
    FileHandle.standardOutput.write(try encode([
        "deployment": scope[0], "witness": witness, "epoch": epoch, "issuer": scope[3], "owner": scope[4],
        "reservePrincipal": "candidate-reserve", "allocatorKey": publicKey(1),
        "recoveryKey": publicKey(2), "acknowledgementKey": publicKey(3),
    ]))
} else {
    let target = String(repeating: "b", count: 64)
    let nonce = UUID().uuidString.lowercased()
    let issued = Int64(Date().timeIntervalSince1970 * 1000)
    let expires = issued + 1000
    let message = (["daiso-fresh-owner-local-recovery-v1"] + scope).map { $0 as Any } + [target, nonce, issued, expires]
    let signature = try key(2).signature(for: encode(message)).map { String(format: "%02x", $0) }.joined()
    let request: [String: Any] = ["target": target, "nonce": nonce, "issued": issued, "expires": expires, "signature": signature]
    FileHandle.standardOutput.write(try encode(["action": "recover", "request": request]))
}
