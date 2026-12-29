import Foundation

/// R27: the item at the top of a list, as a window keeps it, so that a later launch starts there. An item and never an
/// offset: text at another size, or one more card above, moves every offset. `owner` is the person whose list it is, ""
/// for a list that is everybody's, and nobody else is brought to it.
public struct ListPlace<Item: Codable & Hashable>: Codable {
    private let owner: String
    private let item: Item

    /// What to store. The top of the list is the empty string, as before anything was kept.
    public static func saved(_ item: Item?, for owner: String) -> String {
        guard let item, let data = try? JSONEncoder().encode(ListPlace(owner: owner, item: item)) else { return "" }
        return String(decoding: data, as: UTF8.self)
    }

    /// Nil starts the list at its top: nothing was kept, it is somebody else's, or an earlier version wrote it.
    public static func item(from saved: String, for owner: String) -> Item? {
        guard let place = try? JSONDecoder().decode(ListPlace.self, from: Data(saved.utf8)), place.owner == owner else {
            return nil
        }
        return place.item
    }
}
