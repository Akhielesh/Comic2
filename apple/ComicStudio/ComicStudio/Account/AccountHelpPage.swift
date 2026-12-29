import SwiftUI
import UIKit

/// Help, in Account (EXPERIENCE § 4.6.29): the two emails a person can start. They send them from their own mail app.
struct AccountHelpPage: View {
    @State private var showsAddress = false
    @Environment(\.openURL) private var openURL

    var body: some View {
        List {
            Section {
                contact
                problem
            } footer: {
                Text("Report a problem adds the app’s version and this device’s system version to your email.")
                    .foregroundStyle(DSColor.muted)
            }
        }
        .navigationTitle("Help")
        .navigationBarTitleDisplayMode(.inline)
        .alert("No mail app is set up here", isPresented: $showsAddress) {
            Button("Copy address") { copyAddress() }
            Button("OK", role: .cancel) {}
        } message: {
            Text("Write to \(SupportMail.address) from any device.")
        }
        .holdsLinks(while: showsAddress, key: "account.help")
    }

    private var contact: some View {
        Button { write(SupportMail.contact) } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text("Contact us")
                    .foregroundStyle(DSColor.ink)
                Text(verbatim: SupportMail.address)
                    .font(.subheadline)
                    .foregroundStyle(DSColor.muted)
            }
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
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
        Button { write(SupportMail.problem(appVersion: Self.appVersion, system: Self.system)) } label: {
            Text("Report a problem")
                .foregroundStyle(DSColor.ink)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
        }
        .accessibilityHint("Writes an email.")
        .accessibilityIdentifier("account.help.problem")
    }

    private func write(_ mail: URL) {
        openURL(mail) { accepted in
            if !accepted { showsAddress = true }
        }
    }

    private func copyAddress() {
        UIPasteboard.general.string = SupportMail.address
    }

    private static var appVersion: String {
        let info = Bundle.main.infoDictionary
        let version = info?["CFBundleShortVersionString"] as? String ?? "?"
        guard let build = info?["CFBundleVersion"] as? String else { return version }
        return "\(version) (\(build))"
    }

    private static var system: String {
        UIDevice.current.systemName + " " + UIDevice.current.systemVersion
    }
}
