# Fonts in the PDFs

Poppins Regular, Medium and SemiBold as TrueType, for the PDFs Daily Progress draws (`src/progress/papers/pdfPaper.ts`):
jsPDF cannot use the screens' WOFF2 files. Each holds only the Latin letters and everyday punctuation (`DRAWN` in
`pdfPaper.ts` lists them), about 22 KB, plus the peso sign, which Poppins does not have; it comes from Keystone Peso
(`shared/fonts` in the `apg-keystone` repo), drawn to match.

Both are under the SIL Open Font License 1.1: Copyright 2020 The Poppins Project Authors
(https://github.com/itfoundry/Poppins).
