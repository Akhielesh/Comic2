import Foundation
import Security

/// The session in the Keychain: readable after the first unlock, on this device only, never in iCloud or a backup that
/// moves to another device. If the Keychain cannot keep it (an unsigned simulator build), the session lasts until the
/// app closes.
struct AccountKeychain: AccountTokenStore {
    private static var item: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "ai.dreamstreamstudio.comicstudio.account",
            kSecAttrAccount as String: "session",
            kSecAttrSynchronizable as String: false,
            kSecUseDataProtectionKeychain as String: true
        ]
    }

    func load() -> AccountTokens? {
        var query = Self.item
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var found: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data else {
            return nil
        }
        return try? JSONDecoder().decode(AccountTokens.self, from: data)
    }

    func save(_ tokens: AccountTokens?) {
        guard let tokens, let data = try? JSONEncoder().encode(tokens) else {
            SecItemDelete(Self.item as CFDictionary)
            return
        }
        let values: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        if SecItemUpdate(Self.item as CFDictionary, values as CFDictionary) == errSecItemNotFound {
            SecItemAdd(Self.item.merging(values) { _, new in new } as CFDictionary, nil)
        }
    }
}
