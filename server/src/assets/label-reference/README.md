# Shipping label artwork

`source.html` is the supplied Shipping Labels.dc.html, preserved as the source of
the 31 designs. The application parses only its label cards and CSS; it does not
execute the document's scripts. Figtree fonts are bundled under their SIL license.

The preview and PDF renderer share the extracted layouts. Runtime binding replaces
specimen shipment data and decorative codes with order data and CODE128/QR codes.
Template identifiers are internal; the selector shows titles and descriptions.

4x6 and 4x4 pages contain one label. A4 supports two or four labels, preserving
artwork proportions. Unused slots stay empty, including single downloads.

Deployment must include this directory alongside the server's existing assets.
Install Chromium for the API's operating-system user before restarting:

```sh
npx puppeteer browsers install chrome --install-deps
```

`LABEL_CHROME_PATH` can select an existing compatible Chromium executable.
Run `npx tsx src/scripts/labelReferenceTest.ts` from the server directory on the
Windows development machine for source pixel comparisons, data binding, privacy,
and PDF pagination checks. QA output is written to the OS temporary directory.
