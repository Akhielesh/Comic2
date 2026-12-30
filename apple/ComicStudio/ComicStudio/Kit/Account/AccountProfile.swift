import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// What the Profile page edits: the one name every studio shows, and the @name. The rules are the web's
/// (`shared/accountName.ts` and Settings, Profile); what is wrong with a field is said in the app's own voice.
public struct ProfileFields: Sendable, Equatable {
    public enum Field: Sendable, Hashable {
        case name, username
    }

    public static let longestName = 40
    public static let nameNote = "Shown in every studio. In Stream Studio, family and nursery members see it too."

    public var name: String
    public var username: String

    public init(name: String, username: String) {
        self.name = name
        self.username = username
    }

    /// What the account has. Somebody without a name starts from their @name, as on the web.
    public init(_ person: AccountUser, username: String?) {
        let handle = AccountUser.filled(username) ?? AccountUser.filled(person.username) ?? ""
        let joined = [person.firstName, person.lastName].compactMap(AccountUser.filled).joined(separator: " ")
        self.init(name: AccountUser.filled(person.displayName) ?? (joined.isEmpty ? handle : joined), username: handle)
    }

    /// As they are compared and sent.
    public var cleaned: ProfileFields {
        ProfileFields(name: Self.cleanedName(name), username: username.trimmingCharacters(in: .whitespacesAndNewlines))
    }

    public func isChanged(from saved: ProfileFields) -> Bool {
        cleaned != saved.cleaned
    }

    /// Whether `field` still holds what it held in `other`.
    public func holds(_ field: Field, asIn other: ProfileFields) -> Bool {
        switch field {
        case .name: return name == other.name
        case .username: return username == other.username
        }
    }

    /// What has to be put right before these can be saved over `saved`. An @name from before today's rule is not asked
    /// about until it is changed.
    public func problem(over saved: ProfileFields) -> ProfileProblem? {
        let wanted = cleaned
        if wanted.name.isEmpty { return ProfileProblem(field: .name, message: "Add your name.") }
        if wanted.username.isEmpty { return ProfileProblem(field: .username, message: "Add a username.") }
        if wanted.username != saved.cleaned.username, !SignupProfile(username: wanted.username).isUsernameValid {
            return .usernameRule
        }
        return nil
    }

    /// One line with single spaces and no control characters, at most 40 of the web's characters long.
    public static func cleanedName(_ text: String) -> String {
        let words = text.precomposedStringWithCanonicalMapping.unicodeScalars
            .split { $0.properties.isWhitespace || $0.value < 0x20 || $0.value == 0x7F || $0.value == 0xFEFF }
            .map { String(Substring($0)) }
        return limitedName(words.joined(separator: " ")).trimmingCharacters(in: .whitespaces)
    }

    /// The text cut to the longest name, never through a character.
    public static func limitedName(_ text: String) -> String {
        guard text.utf16.count > longestName else { return text }
        var kept = ""
        var room = longestName
        for character in text {
            room -= character.utf16.count
            guard room >= 0 else { break }
            kept.append(character)
        }
        return kept
    }
}

/// Why the profile was not saved, in words for the person, and the field it is about.
public struct ProfileProblem: Error, Sendable, Equatable {
    public let field: ProfileFields.Field
    public let message: String

    public init(field: ProfileFields.Field, message: String) {
        self.field = field
        self.message = message
    }

    static let usernameRule = ProfileProblem(
        field: .username, message: "Use 3–20 letters, numbers or underscores."
    )
    static let usernameTaken = ProfileProblem(field: .username, message: "That username is taken.")

    /// Why the @name was not saved. A cancel or an ended session is thrown on: it is not about the field.
    static func username(_ error: Error) throws -> ProfileProblem {
        if let failure = error as? APIFailure {
            if failure.status == 409 || failure.code == "23505" { return usernameTaken }
            if failure.code == "23514" { return usernameRule }
        }
        return ProfileProblem(field: .username, message: try isOffline(error)
            ? "You’re offline. Your username wasn’t saved."
            : "Couldn’t save your username right now. Try again.")
    }

    static func name(_ error: Error) throws -> ProfileProblem {
        if try isOffline(error) {
            return ProfileProblem(field: .name, message: "You’re offline. Your name wasn’t saved.")
        }
        // The route writes these two for people. Any other answer may hold words that are not.
        if let failure = error as? APIFailure, failure.status == 400 || failure.status == 503,
           let words = AccountUser.filled(failure.message) {
            return ProfileProblem(field: .name, message: words)
        }
        return ProfileProblem(field: .name, message: "Couldn’t save your name right now. Try again.")
    }

    /// A cancel or an ended session is thrown on: it is not about what was sent.
    static func isOffline(_ error: Error) throws -> Bool {
        if error is AccountKeeper.Ending { throw error }
        guard let problem = SignInProblem.from(error) else { throw CancellationError() }
        return problem == .offline
    }
}

/// Why the photo was not changed, in words for the person.
public enum AvatarProblem: Error, Sendable, Equatable, CaseIterable {
    case offline
    case notSaved
    case notRemoved
    /// What was chosen is no picture the device can read.
    case unreadable

    public var message: String {
        switch self {
        case .offline: return "You’re offline. Your photo wasn’t changed."
        case .notSaved: return "Couldn’t save your photo right now. Try again."
        case .notRemoved: return "Couldn’t remove your photo right now. Try again."
        case .unreadable: return "That picture can’t be used. Choose another one."
        }
    }

    /// Why `error` kept a photo from being saved, or from being taken away.
    public init(_ error: Error, isRemoving: Bool) throws {
        self = try ProfileProblem.isOffline(error) ? .offline : isRemoving ? .notRemoved : .notSaved
    }
}

/// What the account's public profile says of the person.
public struct PublicProfile: Sendable, Equatable {
    public let username: String?
    /// Nil also for a photo kept somewhere the app shows none from (`AvatarAddress`).
    public let avatarURL: URL?

    public init(username: String?, avatarURL: URL?) {
        self.username = username
        self.avatarURL = avatarURL
    }
}

/// What the account has after a save, and what kept the rest from being saved.
public struct ProfileSave: Sendable, Equatable {
    public let fields: ProfileFields
    public let problem: ProfileProblem?

    public init(fields: ProfileFields, problem: ProfileProblem? = nil) {
        self.fields = fields
        self.problem = problem
    }
}

extension AccountUser {
    /// The same person with a new name or @name. The name is split as the server splits it: the first word and the rest.
    public func with(name: String? = nil, username: String? = nil) -> AccountUser {
        let words = name?.split(separator: " ", maxSplits: 1).map(String.init)
        return AccountUser(
            id: id, email: email, isEmailConfirmed: isEmailConfirmed, username: username ?? self.username,
            firstName: words == nil ? firstName : words?.first,
            lastName: words == nil ? lastName : words?.dropFirst().first,
            displayName: name ?? displayName, avatarURL: avatarURL, providers: providers, factors: factors
        )
    }

    /// The same person with another photo, or none.
    public func with(avatarURL: URL?) -> AccountUser {
        AccountUser(
            id: id, email: email, isEmailConfirmed: isEmailConfirmed, username: username, firstName: firstName,
            lastName: lastName, displayName: displayName, avatarURL: avatarURL, providers: providers, factors: factors
        )
    }
}

extension SignedInAPI {
    /// The person as the account has them now: the account service's word on the email, the ways in and two-step
    /// sign-in, under the name and @name that every studio shows. It says nothing of the photo (`publicProfile`).
    public func person() async throws -> AccountUser {
        struct Answer: Decodable {
            struct Account: Decodable {
                let name: String?
                let username: String?
            }
            let account: Account
        }
        async let person = asked { try await service.user(access: $0) }
        let answer: Answer = try await read { Self.apiRequest("account/studios", access: $0.access) }
        let username = AccountUser.filled(answer.account.username)
        let name = AccountUser.filled(answer.account.name)
        let user = try await person
        // The answer has no @name when the server could not read it. The kept one is newer than the sign-up's.
        let kept = await keeper.kept?.user
        let known = kept?.id == user.id ? kept?.username : nil
        // Without a name the answer repeats the @name, which is not one the person gave.
        return user.with(name: name == username ? nil : name, username: username ?? known)
    }

    /// Saves what differs from `saved`, in the web's order: the @name, then the name. Nothing else of the profile is
    /// sent, so the phone number, the date of birth and the photo stay as they are. What was saved before a failure
    /// stays saved, and the answer says so. Every try is made in the session of `person`, who pressed Save.
    public func saveProfile(_ fields: ProfileFields, over saved: ProfileFields,
                            for person: String) async throws -> ProfileSave {
        let wanted = fields.cleaned
        var kept = saved
        if wanted.username != saved.cleaned.username {
            do {
                try await saveUsername(wanted.username, for: person)
                kept.username = wanted.username
            } catch {
                return ProfileSave(fields: kept, problem: try .username(error))
            }
        }
        if wanted.name != saved.cleaned.name {
            do {
                kept.name = try await saveName(wanted.name, for: person)
            } catch {
                let problem = try ProfileProblem.name(error)
                guard kept.username != saved.username else { return ProfileSave(fields: kept, problem: problem) }
                return ProfileSave(fields: kept, problem: ProfileProblem(
                    field: problem.field, message: "Your username was saved, but not your name. " + problem.message
                ))
            }
        }
        return ProfileSave(fields: kept)
    }

    /// Row-level security lets a person change their own row only. The answer holds the changed row: none means that
    /// nothing was saved.
    private func saveUsername(_ username: String, for person: String) async throws {
        struct Body: Encodable { let username: String }
        struct Row: Decodable { let username: String? }
        let body = try JSONEncoder().encode(Body(username: username))
        // Setting the same name twice changes nothing more, so a dropped connection may ask again.
        let data = try await send(policy: .idempotent) { tokens in
            var request = service.restRequest("profiles", query: [
                URLQueryItem(name: "id", value: "eq.\(person)"),
                URLQueryItem(name: "select", value: "username")
            ], access: try tokens.of(person).access)
            request.httpMethod = "PATCH"
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.setValue("return=representation", forHTTPHeaderField: "Prefer")
            return request
        }
        guard try !JSONDecoder().decode([Row].self, from: data).isEmpty else { throw SignInProblem.unavailable }
    }

    /// Answers with the name as the server keeps it. It writes the name everywhere it is shown.
    private func saveName(_ name: String, for person: String) async throws -> String {
        struct Body: Encodable { let name: String }
        struct Answer: Decodable {
            let ok: Bool
            let name: String?
        }
        let body = try JSONEncoder().encode(Body(name: name))
        let data = try await send(policy: .idempotent) { tokens in
            var request = Self.apiRequest("account/name", access: try tokens.of(person).access)
            request.httpMethod = "PATCH"
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            return request
        }
        let answer = try JSONDecoder().decode(Answer.self, from: data)
        guard answer.ok else { throw SignInProblem.unavailable }
        return AccountUser.filled(answer.name) ?? name
    }

    // MARK: The photo

    /// Puts a new photo in the person's own folder, as the web does, and answers with its address. Nothing shows it
    /// until `saveAvatar` has it. Sent once: when the answer is lost the file may be there, and trying again is the
    /// person's to decide.
    public func uploadAvatar(_ jpeg: Data, named id: UUID = UUID(), for person: String) async throws -> URL {
        guard let path = AvatarAddress.path(of: person, photo: id) else { throw SignInProblem.unavailable }
        _ = try await send(policy: .once) { tokens in
            service.uploadRequest(path, jpeg: jpeg, access: try tokens.of(person).access)
        }
        return AvatarAddress.url(of: path)
    }

    /// Makes the picture at `url` the photo of `person`, or takes the photo away (nil). The one before stays in its
    /// folder, as on the web. The answer holds the changed row, as for the @name.
    public func saveAvatar(url: URL?, for person: String) async throws {
        struct Row: Decodable { let avatar_url: String? }
        // A dictionary, which sends the null that takes a photo away. A struct would leave the name out.
        let body = try JSONEncoder().encode(["avatar_url": url?.absoluteString])
        let data = try await send(policy: .idempotent) { tokens in
            var request = service.restRequest("profiles", query: [
                URLQueryItem(name: "id", value: "eq.\(person)"),
                URLQueryItem(name: "select", value: "avatar_url")
            ], access: try tokens.of(person).access)
            request.httpMethod = "PATCH"
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.setValue("return=representation", forHTTPHeaderField: "Prefer")
            return request
        }
        guard try !JSONDecoder().decode([Row].self, from: data).isEmpty else { throw SignInProblem.unavailable }
    }
}
