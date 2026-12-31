# Python packages for `run_python`

Pure Python wheels the chat's Python sandbox (`server/src/services/pyodideRunner.ts`) loads from disk when a script imports
them. Pyodide has numpy, pandas, matplotlib, Pillow, lxml and a few hundred more in its own list; it has nothing that writes
an Excel workbook, a Word document, slides or a PDF. These do.

- `server/src/services/python/packages.ts` lists them with their hashes and what they need. The worker adds them to
  Pyodide's lock file, so Pyodide installs them like its own and refuses a file whose SHA-256 is not the listed one.
- The image copies this folder to `/app/python-wheels` (`Dockerfile.cloudflare`). Nothing is fetched from PyPI at run time.
- All licences allow commercial use. fpdf2 (LGPL) is left out on purpose: reportlab makes the PDFs.
- `download.mjs` runs while the image is built. It puts the compiled wheels scripts use most (numpy, pandas, matplotlib,
  Pillow, lxml and what they need, about 20 MB) next to Pyodide, checked against Pyodide's lock file. A package that is
  not there is fetched and checked by the server when a script needs it, and handed to the Python process, which has no
  network (`packages.ts` `fetchPackages`).

To update one: download the wheel from PyPI, check its hash there, replace the file, change its row here and in
`packages.ts`, and run `npx vitest run server/src/services/python`.

| File | Package | Licence | SHA-256 |
|---|---|---|---|
| et_xmlfile-2.0.0-py3-none-any.whl | et-xmlfile | MIT | 7a91720bc756843502c3b7504c77b8fe44217c85c537d85037f0f536151b2caa |
| openpyxl-3.1.5-py2.py3-none-any.whl | openpyxl | MIT | 5282c12b107bffeef825f4617dc029afaf41d0ea60823bbb665ef3079dc79de2 |
| pypdf-7.4.2-py3-none-any.whl | pypdf | BSD-3-Clause | 50c057d2928b337757944aff50d9da4f72666381f9f94f3684f490f1380bd3f7 |
| python_docx-1.2.0-py3-none-any.whl | python-docx | MIT | 3fd478f3250fbbbfd3b94fe1e985955737c145627498896a8a6bf81f4baf66c7 |
| python_pptx-1.0.2-py3-none-any.whl | python-pptx | MIT | 160838e0b8565a8b1f67947675886e9fea18aa5e795db7ae531606d68e785cba |
| reportlab-4.5.1-py3-none-any.whl | reportlab | BSD-3-Clause | 06fce8cb56c83307cfa4909cdf4e6a2ddbb44e5d6ef4d2edca896d7e9769f091 |
| seaborn-0.13.2-py3-none-any.whl | seaborn | BSD-3-Clause | 636f8336facf092165e27924f223d3c62ca560b1f2bb5dff7ab7fad265361987 |
| tabulate-0.10.0-py3-none-any.whl | tabulate | MIT | f0b0622e567335c8fabaaa659f1b33bcb6ddfe2e496071b743aa113f8774f2d3 |
| xlsxwriter-3.3.7-py3-none-any.whl | XlsxWriter | BSD-2-Clause | 84de3a3305e003b4d5a8dfaa48af9b62dc0f3c8a216bda967d032e9e6ec738ae |
