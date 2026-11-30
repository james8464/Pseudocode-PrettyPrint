# Prepare a notarised macOS release

A public Mac release needs a **Developer ID Application** certificate and
notarisation credentials from the same Apple Developer team. Create or download
the certificate in the Apple Developer account and import it on a Mac where
its private key is available. In Keychain Access, export the certificate and
private key together as a password-protected `.p12` file.

Add these [GitHub Actions repository secrets](https://github.com/james8464/Pseudocode-PrettyPrint/settings/secrets/actions).

| Secret | Value |
| --- | --- |
| `APPLE_CERTIFICATE` | The base64-encoded `.p12`. Encode it locally with `openssl base64 -A -in DeveloperID.p12 -out DeveloperID.base64`. |
| `APPLE_CERTIFICATE_PASSWORD` | The password set when exporting the `.p12`. |
| `APPLE_ID` | The email address for an Apple Account on the developer team. |
| `APPLE_PASSWORD` | An [app-specific password](https://support.apple.com/en-us/102654) from that account. |
| `APPLE_TEAM_ID` | The developer team ID from Apple Developer membership details. |

Keep the certificate, private key and passwords out of the repository.

Update the versions in `desktop/src-tauri/tauri.conf.json` and
`desktop/src-tauri/Cargo.toml`. Add `desktop/releases/<version>.md` with the
release notes. Adding that file on `main` requests a release. You can also
run **Build desktop apps** on `main` with **publish** selected to retry a
release, or push the matching version tag.

With the secrets configured, the workflow signs the Mac apps and disk images,
submits the disk images to Apple, and staples the tickets. It verifies the
tickets, Gatekeeper assessment and app launch before publishing. Download and
open the installers from GitHub on a clean Mac to check the first launch.

Without the secrets, the workflow publishes the Windows installer and offline
HTML. The Mac builds are available as test artifacts in GitHub Actions.

- [Developer ID certificates](https://developer.apple.com/developer-id/)
- [Apple’s distribution and notarisation guide](https://developer.apple.com/documentation/xcode/packaging-mac-software-for-distribution)
