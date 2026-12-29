import Foundation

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
}
