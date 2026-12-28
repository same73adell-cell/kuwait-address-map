# Kuwait Address Map | خريطة عناوين الكويت

A bilingual (Arabic/English) open-data reference map for Kuwait. It brings together area references, block and street/address records, and building footprints where the source datasets contain them.

خريطة مرجعية ثنائية اللغة (العربية والإنجليزية) لعناوين الكويت، تجمع بيانات المناطق والقطع والشوارع والعناوين وبصمات المباني حيثما توفرت في المصادر.

## Run locally | التشغيل محلياً

This is a static site. Open `index.html` in a browser, or serve the repository root with any static HTTP server. The bundled data files are read from relative paths, so keep the `data/`, `buildings/`, and `areas.geojson` paths intact.

هذا موقع ثابت. افتح `index.html` في المتصفح أو شغّل خادم ملفات ثابتة من مجلد المشروع. تعتمد الصفحة على مسارات نسبية؛ حافظ على مجلدَي `data/` و`buildings/` وعلى الملف `areas.geojson`.

## Data and provenance | البيانات ومصادرها

- `data/coverage.json`, `data/block-table.json`, and `data/address-index.json` contain the generated area coverage, block and address indexes.
- `buildings/index.json` lists per-area building-footprint files in `buildings/`.
- `areas.geojson` contains the map's area-boundary features. It is not a parcel/cadastral layer.
- The bundled dataset manifests record source, generation date, licensing and interpretation notes. Check them before redistribution or replacing data.
- OpenStreetMap data is licensed under ODbL and requires attribution to OpenStreetMap contributors. PACI-derived area boundaries carry their own source and attribution notes in the manifests.

تحتوي ملفات الفهرسة على تواريخ الإنشاء والمصادر والتراخيص وملاحظات تفسير البيانات. راجعها قبل إعادة التوزيع أو استبدال البيانات. بيانات OpenStreetMap مرخصة وفق ODbL وتتطلب نسبها إلى مساهمي OSM؛ كما يجب الحفاظ على إسناد مصدر الحدود المستمدة من PACI كما هو موضح في ملفات البيانات.

## Validate data before publishing | فحص البيانات قبل النشر

Run the standard-library-only audit from the repository root:

```bash
python3 scripts/validate_data.py
```

It checks JSON parsing, GeoJSON structure, area references, Kuwait-coordinate bounds for address-index origins, building-file links, and feature counts against the building manifest. GitHub Actions runs the same check for relevant pull requests and changes to `main`.

يفحص البرنامج ملفات JSON وGeoJSON، وترابط معرّفات المناطق، ونطاق إحداثيات الكويت، وملفات المباني وأعداد عناصرها. ويُشغّل GitHub Actions الفحص نفسه عند طلبات الدمج والتغييرات ذات الصلة على الفرع الرئيسي.

## Optional data acquisition | جلب بيانات إضافية اختيارياً

`scripts/build_kuwait_geojson.py` is an opt-in acquisition tool for OSM roads, named areas and mapped `addr:housenumber` objects, plus Overture building footprints. Install its dependencies as listed in the script header, then run `python3 scripts/build_kuwait_geojson.py --out kuwait_geo --no-combine` to write separate layers without creating the very large combined file. It uses public Overpass services, which are shared and rate-limited; cached responses are reused from `<out>/_cache`. Choose smaller street/address query cells with `--grid-x` and `--grid-y` if a service times out, and avoid frequent full-country runs.

The address layer contains only house-number objects mapped in OSM; it does not discover unrecorded homes, certify addresses, or guarantee street/block relationships. This tool writes to its own output folder; it does **not** update the production site's indexes. Review the output, coverage, ODbL/source attribution and the current Overture release terms before using it. Only then should a deliberate conversion step update the site's expected files and manifest. A supplied parcel file is not assumed to be official merely because it was passed to `--parcels`; verify its authority, CRS, licence and publication rights first.

`scripts/build_kuwait_geojson.py` أداة اختيارية لجلب الشوارع والمناطق وعناصر `addr:housenumber` المسجلة في OSM، إضافة إلى بصمات المباني من Overture. ثبّت المكتبات المذكورة في رأس الملف، ثم شغّل `python3 scripts/build_kuwait_geojson.py --out kuwait_geo --no-combine` لإنتاج طبقات منفصلة دون إنشاء الملف المدمج الضخم. خدمات Overpass عامة ومشتركة ومحدودة المعدل؛ تُحفظ الردود في `<out>/_cache` لإعادة استخدامها. قلّل حجم خلايا استعلام الشوارع والعناوين بواسطة `--grid-x` و`--grid-y` عند حدوث مهلات، وتجنب التحديثات الشاملة المتكررة.

طبقة العناوين لا تتضمن إلا عناصر أرقام المنازل التي وثقها مساهمو OSM؛ لا تكتشف المنازل غير المسجلة ولا تصادق على العناوين أو تضمن ربطها بالشارع والبلوك. تكتب الأداة إلى مجلد مستقل ولا تحدّث فهارس الموقع المنشور مباشرة. راجع النتائج والتغطية والإسناد والترخيص وشروط إصدار Overture الحالي قبل الاستخدام. ملف القطع الممرر إلى `--parcels` لا يُعد رسمياً لمجرد تمريره؛ تحقّق من مصدره ونظام إحداثياته وترخيصه وحقوق نشره أولاً.

## Important coverage limits | حدود التغطية

This is an open-data reference, not an official address registry. OSM addresses and building footprints reflect what contributors have mapped; a missing record does not prove an address or building does not exist. Area/block/address coverage counts are not completeness percentages for all homes. The site does not claim PACI validation or official parcel boundaries unless a verified authorized source is added.

هذه خريطة مرجعية لبيانات مفتوحة وليست سجلاً رسمياً للعناوين. تعتمد عناوين OSM وبصمات المباني على ما وثّقه المساهمون؛ غياب سجل لا يعني عدم وجود العنوان أو المبنى. أعداد تغطية المناطق والبلوكات والعناوين لا تمثل نسبة اكتمال لكل المنازل، ولا تعني اعتماد PACI أو توفر حدود رسمية للقسائم.
