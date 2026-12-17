# Vendored fonts for software-made share previews (OG images)

Used ONLY by `server/src/comic/publication/ogImage.ts` (sharp + Pango/HarfBuzz) to letter the
1200×630 link-preview card of a published comic. No AI, no network at runtime. The container
image copies this folder to `/usr/local/share/fonts/dreamstream` and runs `fc-cache`
(`Dockerfile.cloudflare`); the build fails if Devanagari + Latin text does not render.

Licence: every file is SIL Open Font License 1.1 (`OFL.txt` is the licence text; the
per-family copyright notices are in `OFL-Bangers.txt` and `OFL-Noto.txt`). OFL allows
bundling and embedding in software; the fonts are not sold on their own.

Provenance (downloaded 2026-10-22, pinned commits):
- Bangers: `https://raw.githubusercontent.com/google/fonts/45e3d5269e4a17d823f6d84470bc084dc5ae46f6/ofl/bangers/`
- Noto: `https://raw.githubusercontent.com/notofonts/notofonts.github.io/957448b6168f09dca2c8005449e9b6f3fd2dd207/fonts/<Family>/unhinted/ttf/`
  (static, unhinted TTF builds; Pango does its own hinting/AA)

CJK (Japanese, Korean, Chinese) is phase 2 (≈ 15–20 MB); until then a CJK title is drawn
in the source language on the image while `og:title` still carries the translation, so a
preview never shows tofu boxes. Inter was replaced by Noto Sans SemiBold/Bold (same metrics
class, one family for Latin/Greek/Cyrillic, keeps the image lean).

| File | Family (fontconfig) | Style | Bytes | SHA-256 |
|---|---|---|---|---|
| Bangers-Regular.ttf | Bangers | Regular | 93148 | 4160a7311de9342674cce9160cde9fcbb30f48190397d86ff1b70b455af65824 |
| NotoSans-Bold.ttf | Noto Sans | Bold | 432376 | 87cb2d84472a7d66da659ee47b6cdb9552326e8c128245231f191b6ac72529d9 |
| NotoSans-SemiBold.ttf | Noto Sans | SemiBold | 431500 | a7af8d4a11e8e49fea9a19786a6469210b512cd4061413e8036bdd2425722795 |
| NotoSansArabic-Bold.ttf | Noto Sans Arabic | Bold | 141852 | f4cb79f842a07d1bcf597879574358fb7010f73761396d1d0f2445dfedb4d2ca |
| NotoSansBengali-Bold.ttf | Noto Sans Bengali | Bold | 102440 | 2fe8d779e0f19576d1fc11e39f9154b4326a17b693215017dd1f5a8898c3f2c3 |
| NotoSansDevanagari-Bold.ttf | Noto Sans Devanagari | Bold | 183412 | ff2f76a23aad41e0608c2d7dbc4bacd247ff3bec78f0ec2a8fb106b561636e58 |
| NotoSansGujarati-Bold.ttf | Noto Sans Gujarati | Bold | 140812 | 3ce0cf6e1d0bfe2ef5823772eeb2f25da28ec0c2c1d99c0fce529025723e61a1 |
| NotoSansGurmukhi-Bold.ttf | Noto Sans Gurmukhi | Bold | 35712 | d16804da302ecb2a7defe0502e65136870445fd88f9fddaef60b68d5f1ee7386 |
| NotoSansKannada-Bold.ttf | Noto Sans Kannada | Bold | 133868 | e989c72f6fec5a0b3366af5f90e3ce8b2b8a350fc5286c6374f0353937e513f5 |
| NotoSansMalayalam-Bold.ttf | Noto Sans Malayalam | Bold | 75916 | 165d635d82b0eb0a04275b92b9334c1ece679b99f263727c24c7c92ebcab51e9 |
| NotoSansTamil-Bold.ttf | Noto Sans Tamil | Bold | 46428 | 04a472e49fa83b387976756554fe179de631a950d79f652ebba14a39a44f5d71 |
| NotoSansTelugu-Bold.ttf | Noto Sans Telugu | Bold | 165564 | 44393b05a863057cc2cbfe86623fc20b906b00cf19a2ae9304cdd0f3608889db |

## Masthead and link-card faces (PUB-1)

The cover mastheads and the link-card designs (`server/src/comic/publication/ogTemplates.ts`) letter with the SAME
faces the browser draws (`shared/comic/lettering/masthead.ts`). They come from the exactly pinned @fontsource packages
the client already ships (package.json), latin subset, unwrapped from WOFF to TrueType by
`scripts/fonts/woffToSfnt.mjs --vendor` (node:zlib only): every table's bytes are the package's, only the WOFF wrapper
is removed (a format change, no glyph or name edits). Licences: SIL OFL 1.1 (`OFL.txt`; copyright lines in
`OFL-Masthead.txt`), and Apache 2.0 for Luckiest Guy (`LICENSE-Apache-2.0-LuckiestGuy.txt`). Total ≈ 255 KB.
Characters outside the latin subset fall back to the Noto faces above (Pango's family list).

| File | Source (package@version, file) | Bytes | SHA-256 |
|---|---|---|---|
| LuckiestGuy-Regular.ttf | @fontsource/luckiest-guy@5.3.0 luckiest-guy-latin-400-normal.woff | 40324 | 31b2ed26c265bb5984531bdb99b0d10ca1b1499f3e2597566e41977828a9a775 |
| LilitaOne-Regular.ttf | @fontsource/lilita-one@5.3.0 lilita-one-latin-400-normal.woff | 24344 | fc38f215d3d618a9f4433bff65f10cdaac1bd87e2e0001bc8af856021095f384 |
| Fredoka-Bold.ttf | @fontsource/fredoka@5.3.0 fredoka-latin-700-normal.woff | 36124 | 8d8228c2f2d2e217d1e6069b28f4de8e15dd4bb1f339028f49f40717eb751f3f |
| Kalam-Bold.ttf | @fontsource/kalam@5.3.0 kalam-latin-700-normal.woff | 28884 | 3545c68c84d8bd6b229110874d7ac5a1912bb27f926d86750b9172da3d56e3fc |
| Cinzel-Bold.ttf | @fontsource/cinzel@5.3.0 cinzel-latin-700-normal.woff | 31292 | 35f0ba52c9e263d0e1b716eedd1048698fc951ce93b8b2eb68f0c572d8b4d10c |
| AtkinsonHyperlegible-Bold.ttf | @fontsource/atkinson-hyperlegible@5.3.0 atkinson-hyperlegible-latin-700-normal.woff | 23964 | 5d70d0251b87ec2cf5cd9d014e82ba375d2d49af28414a0978f034d85c9e5647 |
| BowlbyOneSC-Regular.ttf | @fontsource/bowlby-one-sc@5.3.0 bowlby-one-sc-latin-400-normal.woff | 30668 | 8ff29d6b6aba34ed7741d47f67d264b2f5d082e34c73e4fff842d418efb302aa |
| Bungee-Regular.ttf | @fontsource/bungee@5.3.0 bungee-latin-400-normal.woff | 39592 | eabbf295984a16c2198cd863ecbe05f0d2f32fe591448482394ffcf00ac72b07 |

Verify: `cd server/assets/fonts && sha256sum *.ttf` must match the tables. Total ≈ 2.3 MB.
