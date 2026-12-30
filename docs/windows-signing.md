# Verify a HeartReadr Windows installer

For releases with signatures, download the `.exe`, its matching `.exe.sig`, and
`HeartReadr-signing.cer` into the same folder. Older unsigned releases such as
v0.1.3 cannot be verified this way.

The certificate is self-signed. Windows may still warn about the publisher.
**Do not install the certificate in Windows.** Check the SHA-256 fingerprint
below against a trusted copy of this guide or a fingerprint you previously saved.
An attacker who can replace both the downloads and your reference fingerprint
could substitute their own key.

Open PowerShell in the download folder. Paste this entire block and enter the
exact installer filename when prompted:

```powershell
& {
    $ErrorActionPreference = 'Stop'
    $installer = Get-Item -LiteralPath (Read-Host 'Installer filename')
    $cer = Join-Path $installer.DirectoryName 'HeartReadr-signing.cer'
    $pin = '09daff5fc851863ba91d420aab7a46fffe591e3b55afab58ff12b26a056d17c2'
    $cert = [Security.Cryptography.X509Certificates.X509Certificate2]::new($cer)
    $sha = [Security.Cryptography.SHA256]::Create()
    if ([BitConverter]::ToString($sha.ComputeHash($cert.RawData)).Replace('-', '') -ne $pin) {
        throw 'Unexpected signing certificate'
    }
    $rsa = [Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPublicKey($cert)
    $signature = [IO.File]::ReadAllBytes($installer.FullName + '.sig')
    $file = $installer.OpenRead()
    try {
        if (!$rsa.VerifyData($file, $signature, [Security.Cryptography.HashAlgorithmName]::SHA256,
                             [Security.Cryptography.RSASignaturePadding]::Pkcs1)) {
            throw 'Invalid installer signature'
        }
        "Verified: $($installer.Name)"
    } finally {
        $file.Dispose()
        $rsa.Dispose()
        $sha.Dispose()
        $cert.Dispose()
    }
}
```

Only proceed if you see `Verified:` for the expected file. This checks the entire
installer against HeartReadr's key. It doesn't establish the publisher's legal
identity, guarantee safety, or detect substitution of an older signed release.
`SHA256SUMS.txt` is an additional check for download errors.

## Maintainers

Run **Windows installer** manually on `main` with **Sign the tested installer**
checked. Review the commit and build before approving the `windows-signing`
environment. Only the signing job uses `HEARTREADR_WINDOWS_KEY` (PEM).
After Desktop QA passes for the same commit, attach all four files from
`heartreadr-windows-x64-signed` to the release. The unsigned build artifact
has an identically named installer; keep the two downloads separate.

For local signing on macOS, install OpenSSL, `osslsigncode` and `shasum`.
Keep the private key at `~/.config/heartreadr/windows-signing/private.pem`
(permissions `0600`), or set `HEARTREADR_KEY_FILE`. Keep an encrypted backup.
Never commit the key or put it in a release.

```sh
bash scripts/sign-windows.sh dist-release/HeartReadr-1.0.0-windows-x64-setup.exe
```

The script verifies Authenticode against the repository's public certificate,
then signs and verifies the final bytes separately. Move `dist-release/signed/`
before the next run. Signing covers the installer only. There is no external
timestamp; renew the certificate before December 29, 2031 and publish the new
fingerprint through a trusted channel.
