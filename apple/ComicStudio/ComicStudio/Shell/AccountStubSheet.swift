import SwiftUI
import UIKit

/// The Account sheet's layer: full height on iPhone, the form size on iPad (EXPERIENCE § 2.6).
struct AccountStubLayer: Presentable {
    var style: PresentationStyle { .formSheet }

    func makeContent() -> some View {
        AccountStubSheet()
    }
}

/// R22's stub until the Account sheet arrives with sign-in: what a signed-out person can already use, Help, Terms and
/// Privacy, then Done. Help writes to the published support address, shown so it can be copied when Mail is not set up.
struct AccountStubSheet: View {
    @Environment(\.dismiss) private var dismiss

    private static let supportAddress = "support@dreamstreamstudio.ai"
    private static let help = URL(string: "mailto:support@dreamstreamstudio.ai")!
    private static let terms = URL(string: "https://dreamstreamstudio.ai/?view=terms")!
    private static let privacy = URL(string: "https://dreamstreamstudio.ai/?view=privacy")!

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Link(destination: Self.help) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Help")
                                .foregroundStyle(DSColor.ink)
                            Text(Self.supportAddress)
                                .font(.subheadline)
                                .foregroundStyle(DSColor.muted)
                        }
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    }
                    .accessibilityLabel("Help")
                    .accessibilityValue(Self.supportAddress)
                    .accessibilityHint("Writes an email.")
                    .accessibilityIdentifier("account.help")
                    .contextMenu {
                        Button("Copy address", systemImage: "doc.on.doc") {
                            UIPasteboard.general.string = Self.supportAddress
                        }
                    }
                }
                Section {
                    Link(destination: Self.terms) {
                        Text("Terms").foregroundStyle(DSColor.ink)
                    }
                    .accessibilityIdentifier("account.terms")
                    Link(destination: Self.privacy) {
                        Text("Privacy").foregroundStyle(DSColor.ink)
                    }
                    .accessibilityIdentifier("account.privacy")
                }
            }
            .navigationTitle("Account")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                        .accessibilityIdentifier("account.done")
                }
            }
        }
    }
}
