import Observation
import PhotosUI
import SwiftUI
import UIKit

/// The person's photo on the Profile page, and under it the way to another one or to none. What was chosen shows at
/// once; when it could not be saved the photo from before comes back, with the reason under the buttons.
struct ProfilePhotoRow: View {
    let person: AccountUser
    @State private var model = ProfilePhotoModel()
    @State private var network = NetworkStatus.shared
    @State private var isPicking = false
    @State private var picked: PhotosPickerItem?

    private static let size: CGFloat = 96

    var body: some View {
        VStack(spacing: 14) {
            picture
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) { buttons }
                VStack(spacing: 8) { buttons }
            }
            // As for Save on this page, whose line says why.
            .disabled(model.change != nil || network.isOffline)
            if let problem = model.problem {
                AccountProblemLine(text: problem.message, id: "profile.photo.problem")
            }
        }
        .frame(maxWidth: .infinity)
        // The system's own picker: the app sees what is chosen in it and nothing else, so there is nothing to allow.
        .photosPicker(isPresented: $isPicking, selection: $picked, matching: .images, preferredItemEncoding: .current)
        .holdsLinks(while: isPicking, key: "profile.photo")
        .onChange(of: picked) { _, item in
            guard let item else { return }
            picked = nil
            model.choose(for: person.id) { try await item.loadTransferable(type: Data.self) }
        }
        .dsHaptic(.failureShown, trigger: model.problems)
        .onChange(of: model.problems) { _, _ in announce(model.problem?.message) }
        .onChange(of: model.saves) { _, _ in tellSaved() }
    }

    private var picture: some View {
        Group {
            switch model.change {
            case nil, .reading:
                AvatarPicture(person: person, size: Self.size)
            case .picture(let image):
                AvatarCircle(image: image, initials: person.initials, size: Self.size)
            case .removal:
                AvatarCircle(image: nil, initials: person.initials, size: Self.size)
            }
        }
        .overlay {
            if model.change != nil {
                ProgressView()
                    .tint(DSColor.ink)
                    .frame(width: 36, height: 36)
                    .background(.regularMaterial, in: Circle())
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(person.avatarURL == nil ? "No photo yet" : "Your photo")
        .accessibilityValue(model.change == nil ? "" : "Saving")
        .accessibilityAddTraits(.isImage)
        .accessibilityIdentifier("profile.photo")
    }

    @ViewBuilder
    private var buttons: some View {
        Button(person.avatarURL == nil ? "Add photo" : "Change photo", action: pick)
            .buttonStyle(OutlineButtonStyle())
            .accessibilityIdentifier("profile.photo.change")
        if person.avatarURL != nil {
            Button("Remove photo", role: .destructive) { model.remove(for: person.id) }
                .buttonStyle(OutlineButtonStyle())
                .accessibilityIdentifier("profile.photo.remove")
        }
    }

    private func pick() {
        #if DEBUG && targetEnvironment(simulator)
        if let photo = AccountUITestSeam.photo { return model.choose(for: person.id) { photo } }
        #endif
        isPicking = true
    }

    private func tellSaved() {
        announce(AccountSession.shared.user?.avatarURL == nil ? "Photo removed" : "Photo saved")
    }

    private func announce(_ words: String?) {
        guard let words else { return }
        UIAccessibility.post(notification: .announcement, argument: words)
    }
}

/// A change of the photo, from the choice to the answer. One at a time, and only ever for the person whose page it was
/// made on: a picture may still be coming from iCloud when they sign out and somebody else signs in.
@MainActor
@Observable
final class ProfilePhotoModel {
    enum Change {
        /// What was chosen is still on its way, perhaps from iCloud.
        case reading
        case picture(UIImage)
        case removal
    }

    /// What is being saved now, and shown until the answer is here.
    private(set) var change: Change?
    private(set) var problem: AvatarProblem?
    /// Counts the problems, so the same one twice is told twice.
    private(set) var problems = 0
    private(set) var saves = 0

    func choose(for person: String, _ read: @escaping () async throws -> Data?) {
        save(for: person, showing: .reading) {
            let photo = try await Self.photo(from: read)
            self.change = .picture(photo.image)
            return photo
        }
    }

    func remove(for person: String) {
        save(for: person, showing: .removal) { nil }
    }

    private func save(for person: String, showing first: Change,
                      _ make: @escaping () async throws -> AccountSession.NewPhoto?) {
        guard change == nil else { return }
        problem = nil
        change = first
        // Its own task: closing the page does not cut a save off.
        Task {
            defer { change = nil }
            do {
                if try await AccountSession.shared.savePhoto(try await make(), for: person) { saves += 1 }
            } catch {
                problem = error as? AvatarProblem ?? .unreadable
                problems += 1
            }
        }
    }

    private static func photo(from read: () async throws -> Data?) async throws -> AccountSession.NewPhoto {
        do {
            guard let data = try await read() else { throw AvatarProblem.unreadable }
            let jpeg = try await PhotoTranscoder.avatarJPEG(from: data)
            let image = await Task.detached(priority: .userInitiated) { AvatarPhotos.decode(jpeg) }.value
            guard let image else { throw AvatarProblem.unreadable }
            return AccountSession.NewPhoto(jpeg: jpeg, image: image)
        } catch {
            // A picture that is only in iCloud does not come without a connection either.
            throw NetworkStatus.shared.isOffline ? AvatarProblem.offline : .unreadable
        }
    }
}
