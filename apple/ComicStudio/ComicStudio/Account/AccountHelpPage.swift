import SwiftUI
import UIKit

/// Help, in Account (EXPERIENCE § 4.6.29): the two emails a person can start. They send them from their own mail app.
struct AccountHelpPage: View {
    private static let version = AppVersion(Bundle.main.infoDictionary)
    @State private var showsAddress = false
    @Environment(\.openURL) private var openURL

    var body: some View {
        List {
            Section {
                contact
                problem
            } footer: {
                Text("Report a problem adds the app’s version and your \(OnDeviceWords.deviceName)’s system version "
                    + "to your email.")
                    .foregroundStyle(DSColor.muted)
            }
        }
        .navigationTitle("Help")
        .navigationBarTitleDisplayMode(.inline)
        .supportAddressAlert(isPresented: $showsAddress)
        .holdsLinks(while: showsAddress, key: "account.help")
    }

    private var contact: some View {
        Button { write(SupportMail.contact) } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Contact us")
                        .foregroundStyle(DSColor.ink)
                    Text(verbatim: SupportMail.address)
                        .font(.subheadline)
                        .foregroundStyle(DSColor.muted)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                AccountRowArrow()
            }
            .contentShape(Rectangle())
        }
        .accessibilityLabel("Contact us")
        .accessibilityValue(SupportMail.address)
        .accessibilityHint("Writes an email.")
        .accessibilityInputLabels(["Contact us", "Contact"])
        .accessibilityIdentifier("account.help.contact")
        .accessibilityAction(named: "Copy address") { copyAddress() }
        .contextMenu {
            Button("Copy address", systemImage: "doc.on.doc") { copyAddress() }
        }
    }

    private var problem: some View {
        Button { write(SupportMail.problem(appVersion: Self.version.numbers, system: Self.system)) } label: {
            AccountRowLabel(title: "Report a problem", opensOutside: true)
        }
        .accessibilityHint("Writes an email.")
        .accessibilityIdentifier("account.help.problem")
    }

    private func write(_ mail: URL) {
        openURL(mail) { accepted in
            if !accepted { showsAddress = true }
        }
    }

    private func copyAddress() { SupportMail.copyAddress() }

    private static var system: String {
        UIDevice.current.systemName + " " + UIDevice.current.systemVersion
    }
}

extension SupportMail {
    @MainActor static func copyAddress() {
        UIPasteboard.general.string = address
    }
}

extension View {
    /// For an email that no app here can write.
    func supportAddressAlert(isPresented: Binding<Bool>) -> some View {
        alert("No mail app is set up here", isPresented: isPresented) {
            Button("Copy address") { SupportMail.copyAddress() }
            Button("OK", role: .cancel) {}
        } message: {
            Text("Write to \(SupportMail.address) from any device.")
        }
    }
}
