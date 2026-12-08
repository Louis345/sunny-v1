// Free page text for the school-paper sorter: macOS Vision OCR (VNRecognizeTextRequest) through JavaScript for
// Automation, so it needs no Xcode. Usage: osascript -l JavaScript ocr.js <file.pdf|image>
// Prints JSON: {"engine":"apple-vision-ocr","pages":[{"page":1,"text":"..."}]}
ObjC.import("Foundation");
ObjC.import("AppKit");
ObjC.import("Quartz");
ObjC.import("Vision");

function recognize(data) {
  const request = $.VNRecognizeTextRequest.alloc.init;
  request.recognitionLevel = 0; // accurate
  request.usesLanguageCorrection = true;
  const handler = $.VNImageRequestHandler.alloc.initWithDataOptions(data, $.NSDictionary.alloc.init);
  const error = Ref();
  if (!handler.performRequestsError($([request]), error)) throw new Error("vision_failed");
  const lines = [];
  const results = request.results;
  for (let i = 0; i < results.count; i++) {
    const candidate = results.objectAtIndex(i).topCandidates(1).firstObject;
    if (candidate && !candidate.isNil()) lines.push(candidate.string.js);
  }
  return lines.join("\n");
}

// Vision reads encoded image bytes; a rendered PDF page is handed over as TIFF.
function bytesOf(image) {
  return image.TIFFRepresentation;
}

function run(argv) {
  const file = argv[0];
  const url = $.NSURL.fileURLWithPath(file);
  const pages = [];
  if (/\.pdf$/i.test(file)) {
    const doc = $.PDFDocument.alloc.initWithURL(url);
    if (!doc || doc.isNil()) throw new Error("pdf_unreadable");
    for (let i = 0; i < doc.pageCount; i++) {
      const page = doc.pageAtIndex(i);
      const bounds = page.boundsForBox(0);
      const scale = 2200 / Math.max(bounds.size.width, bounds.size.height);
      const image = page.thumbnailOfSizeForBox($.NSMakeSize(bounds.size.width * scale, bounds.size.height * scale), 0);
      pages.push({ page: i + 1, text: recognize(bytesOf(image)) });
    }
  } else {
    const data = $.NSData.dataWithContentsOfURL(url);
    if (!data || data.isNil()) throw new Error("image_unreadable");
    pages.push({ page: 1, text: recognize(data) });
  }
  return JSON.stringify({ engine: "apple-vision-ocr", pages });
}
