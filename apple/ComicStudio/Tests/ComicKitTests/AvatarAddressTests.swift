import XCTest
@testable import ComicKit

final class AvatarAddressTests: XCTestCase {
    private let storage = "https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/"
    private let person = "11111111-2222-4333-8444-555555555555"

    func testDreamStreamsOwnStorageIsShown() {
        for file in [person + "/avatar-0c7c7f5e.jpeg", person + "/avatar%20one.png", "avatars/old.webp"] {
            XCTAssertEqual(AvatarAddress.own(storage + file)?.absoluteString, storage + file)
        }
        XCTAssertEqual(AvatarAddress.own(" " + storage + "a.png\n")?.absoluteString, storage + "a.png")
        XCTAssertEqual(AvatarAddress.own(storage + "a.png?t=1#x")?.absoluteString, storage + "a.png", "only the file")
        XCTAssertEqual(AvatarAddress.own(storage.replacingOccurrences(of: "bdjf", with: "BDJF") + "a.png")?.absoluteString,
                       storage + "a.png")
    }

    func testNoOtherAddressIs() {
        let others = [
            nil, "", "avatar.png", person + "/avatar.jpeg",
            storage.replacingOccurrences(of: "https", with: "http") + "a.png",
            storage.replacingOccurrences(of: "supabase.co", with: "supabase.co.example.com") + "a.png",
            storage.replacingOccurrences(of: "supabase.co", with: "supabase.co:8443") + "a.png",
            storage.replacingOccurrences(of: "https://", with: "https://mira@") + "a.png",
            "https://pictures.example.com/storage/v1/object/public/comic-assets/a.png",
            storage.replacingOccurrences(of: "comic-assets", with: "other-bucket") + "a.png",
            storage.replacingOccurrences(of: "/public/", with: "/sign/") + "a.png",
            storage, storage + "../other-bucket/a.png", storage + "%2e%2e/other-bucket/a.png",
            storage + "a%2F..%2F..%2Fother-bucket/a.png", storage + "a//b.png", storage + "./a.png", storage + "a%5C..%5Cb.png"
        ]
        for address in others { XCTAssertNil(AvatarAddress.own(address), address ?? "none") }
    }

    func testANewPhotoIsNamedAsTheWebNamesIt() throws {
        let id = try XCTUnwrap(UUID(uuidString: "0C7C7F5E-1A2B-4C3D-8E4F-5A6B7C8D9E0F"))
        let path = try XCTUnwrap(AvatarAddress.path(of: person, photo: id))
        XCTAssertEqual(path, person + "/avatar-0c7c7f5e-1a2b-4c3d-8e4f-5a6b7c8d9e0f.jpeg")
        XCTAssertEqual(AvatarAddress.url(of: path).absoluteString, storage + path)
        XCTAssertEqual(AvatarAddress.own(AvatarAddress.url(of: path).absoluteString), AvatarAddress.url(of: path),
                       "what the app saves it shows again")
        for nobody in ["", "mira", "../" + person, person + "/x"] {
            XCTAssertNil(AvatarAddress.path(of: nobody, photo: id), nobody)
        }
    }
}
