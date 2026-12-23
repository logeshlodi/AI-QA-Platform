// Stands in for cheerio under WebdriverIO, which loads it only inside getHTML(), and nothing here calls
// that: the screens are native, with no HTML to read. cheerio 1.2 and its selector packages ask for
// domutils 3, which has two high advisories (GHSA-42h4-gpjh-8xhf, GHSA-67qx-9g9r-35qr) fixed only in
// domutils 4, and cheerio does not run on 4. Drop the stub once a cheerio release does.
exports.load = function load() {
  throw new Error(
    "getHTML() needs cheerio, which is not installed (packages/mobile-framework/stubs/cheerio): read the element's text or attributes instead.",
  );
};
