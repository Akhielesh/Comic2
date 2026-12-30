import Foundation
import UIKit

/// The person's own facts, for the Profile and Security pages. An answer that comes after they signed out, or after
/// somebody else signed in, is dropped.
extension AccountSession {
    /// The person as the account has them now, or nil when it could not be read. Hand it to `take` to show it.
    func readPerson() async -> AccountUser? {
        guard phase == .signedIn, let id = user?.id else { return nil }
        do {
            let person = try await api.person()
            return user?.id == id && person.id == id ? person : nil
        } catch is AccountKeeper.Ending {
            await sessionMayHaveEnded()
        } catch {
            // What the app knew stays.
        }
        return nil
    }

    /// Saves what differs from `saved`; what was saved shows on every screen at once. Nil when nobody is left to tell.
    func saveProfile(_ fields: ProfileFields, over saved: ProfileFields) async -> ProfileSave? {
        guard phase == .signedIn, let id = user?.id else { return nil }
        do {
            let save = try await api.saveProfile(fields, over: saved, for: id)
            guard let person = user, person.id == id else { return nil }
            let now = save.fields
            profileWasSaved()
            await take(person.with(name: now.name == saved.name ? nil : now.name,
                                   username: now.username == saved.username ? username : now.username))
            return save
        } catch is AccountKeeper.Ending {
            await sessionMayHaveEnded()
        } catch {
            // Only a cancel comes here, and a save is never cancelled.
        }
        return nil
    }

    /// A profile photo ready to be sent, and the same picture as it is drawn.
    struct NewPhoto {
        let jpeg: Data
        let image: UIImage
    }

    /// Makes `photo` the one of `person`, who chose it, or takes away the one they have (nil); every screen shows it at
    /// once. Throws an `AvatarProblem`. False when they are no longer the one signed in.
    func savePhoto(_ photo: NewPhoto?, for person: String) async throws -> Bool {
        guard phase == .signedIn, user?.id == person else { return false }
        do {
            var url: URL?
            if let photo {
                url = try await api.uploadAvatar(photo.jpeg, named: Self.newPhotoName(), for: person)
            }
            try await api.saveAvatar(url: url, for: person)
            guard user?.id == person else { return false }
            if let photo, let url { AvatarPhotos.shared.keep(photo.image, for: url) }
            profileWasSaved()
            await take(photo: url)
            return true
        } catch is AccountKeeper.Ending {
            await sessionMayHaveEnded()
            return false
        } catch {
            guard let problem = try? AvatarProblem(error, isRemoving: photo == nil) else { return false }
            throw problem
        }
    }

    private static func newPhotoName() -> UUID {
        #if DEBUG && targetEnvironment(simulator)
        if let name = AccountUITestSeam.photoName { return name }
        #endif
        return UUID()
    }
}
