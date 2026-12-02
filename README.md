# Ourlib – New Arrivals 3D Carousel (Koha OPAC)

A 3D ring carousel for the Koha OPAC that showcases newly added books.
Add one `<div>` and one `<script>` tag and you are done. No jQuery or Bootstrap dependency.

**Version:** 1.1.1

---

## 1. Quick Start

Paste this into your Koha **OpacMainUserBlock** (or any News / HTML block):

```html
<div id="ourlib-new-arrivals"
     data-branches-report="34"
     data-arrivals-report="35"
     data-brand="#b71c1c"
     data-max="20"></div>

<script src="https://mayursonar0601.github.io/cdn/new_arrival_carrousel.js?v=3"></script>
```

That's it. Save, then hard-refresh the OPAC page with **Ctrl + Shift + R**.

> **Keep in mind**
> - Always place the `<script>` **below** the `<div>`.
> - Only `data-arrivals-report` is required. Everything else is optional.
> - Replace the report IDs (`34`, `35`) with the IDs from your own Koha instance.

---

## 2. How It Works (Flow)

```mermaid
flowchart TD
    A[OPAC page loads] --> B[Script looks for the div #ourlib-new-arrivals]
    B --> C[Reads the div's data-* attributes]
    C --> D{data-branches-report set?}
    D -- Yes --> E[Branches report runs - list of branchcodes]
    E --> F{How many libraries?}
    F -- 2 or more --> G[Tabs are shown: BVC, CDT, ...]
    F -- Only 1 --> H[Tabs are hidden]
    D -- No --> I[No tabs, all new arrivals]
    G --> J[New arrivals report runs for the first tab]
    H --> J
    I --> J
    J --> K[List of books returned - up to data-max]
    K --> L[A cover image is looked up for each book]
    L --> M[Covers are drawn on the 3D ring]
    M --> N[Autoplay, swipe, arrows, tab switching]
```

### How covers are found
For each book, cover sources are tried in this order. The first one that works is used:

1. Koha's own cover image (if `imagenumber` is present)
2. Open Library (by ISBN)
3. Amazon (by ISBN)
4. Google Books (by ISBN, last resort)
5. If nothing is found, a **"No image"** placeholder is shown

### Caching (keeps the page fast)
| What | For how long | Where |
|---|---|---|
| Report data | Fresh for 10 minutes, then refreshed in the background. Stale data is used for up to 24 hours | Browser localStorage |
| Book covers | 7 days | Browser IndexedDB |
| "No image" results | Retried after 30 minutes | Browser IndexedDB |

---

## 3. Reports (What to create in Koha)

The carousel reads its data from Koha's `svc/report`. Two reports are used.

### Report 1 – Branches (optional)
Used only for the tabs. One column is required: **`branchcode`**

```sql
SELECT branchcode FROM branches ORDER BY branchcode
```

If `data-branches-report` is not set, no tabs are created and all new arrivals are shown together.

### Report 2 – New Arrivals (required)
This report takes **one SQL parameter** (the branchcode) and must return these columns:

| Column | Required? | Purpose |
|---|---|---|
| `biblionumber` | Yes | Book link and cache key |
| `title` | Yes | Caption text below the carousel |
| `isbn` | No (but needed for covers) | Used to fetch covers from Open Library / Amazon / Google |
| `imagenumber` | No | Koha's own cover image |

Example (adjust to your setup):

```sql
SELECT b.biblionumber,
       b.title,
       MAX(bi.isbn) AS isbn,
       (SELECT MIN(bim.imagenumber)
          FROM biblioimages bim
         WHERE bim.biblionumber = b.biblionumber) AS imagenumber
  FROM biblio b
  JOIN biblioitems bi ON bi.biblionumber = b.biblionumber
  JOIN items i        ON i.biblionumber  = b.biblionumber
 WHERE i.homebranch = <<Library|branches>>
 GROUP BY b.biblionumber, b.title
 ORDER BY MAX(i.dateaccessioned) DESC
 LIMIT 30
```

> Reports must be reachable from the OPAC. To test, open this in your browser:
> `/cgi-bin/koha/svc/report?id=35&annotated=1&sql_params=BRANCHCODE`
> (replace `BRANCHCODE` with a real branchcode). You should see JSON data.

---

## 4. Customising (HTML attributes)

All settings are controlled through `data-*` attributes on the `<div>`. You do not need to touch the code.

| Attribute | Default | Description | Example |
|---|---|---|---|
| `data-arrivals-report` | *(required)* | ID of the new arrivals report | `data-arrivals-report="35"` |
| `data-branches-report` | *(none)* | ID of the branches report. If set, tabs are created | `data-branches-report="34"` |
| `data-brand` | `#dc3545` | Main color (title, tabs, arrows, spinner) | `data-brand="#b71c1c"` |
| `data-title` | `New Arrivals` | Heading shown above the carousel | `data-title="Recently Added"` |
| `data-max` | `15` | How many books to show | `data-max="20"` |
| `data-autoplay` | `3000` | Auto-rotate interval in milliseconds. `0` turns it off | `data-autoplay="5000"` |
| `data-lift` | `1` | How high the back covers rise | `data-lift="1.3"` |

### Common examples

**Single library (no tabs needed)**
```html
<div id="ourlib-new-arrivals"
     data-arrivals-report="35"></div>
```

**Custom color and heading**
```html
<div id="ourlib-new-arrivals"
     data-branches-report="34"
     data-arrivals-report="35"
     data-brand="#0d6efd"
     data-title="Recently Added"></div>
```

**Autoplay off**
```html
<div id="ourlib-new-arrivals"
     data-branches-report="34"
     data-arrivals-report="35"
     data-autoplay="0"></div>
```

**Denser ring with the back row higher**
```html
<div id="ourlib-new-arrivals"
     data-branches-report="34"
     data-arrivals-report="35"
     data-max="25"
     data-lift="1.4"></div>
```

### Behaviour notes
- With a light brand color (for example yellow), button and tab text switches to dark automatically so it stays readable.
- If only one branch is found, the tabs are **hidden automatically**.
- Autoplay pauses while the mouse is over the carousel.
- Left/right arrow keys, the arrow buttons, and swipe/drag all work. Clicking a side cover rotates it to the front. Clicking the front cover opens the book record.

---

## 5. Advanced Customisation

### a) Cover size (via CSS, without touching the JS)
Add this to **OPACUserCSS**:

```css
#ourlib-new-arrivals .ourlib-na { --na-w: 130px; }
```

The default is `150px` (`110px` on mobile).

### b) Settings you can change directly in the JS
In `new_arrival_carrousel.js`:

| What to change | Where | How |
|---|---|---|
| Size of the back covers | `draw()` → `const scale = 0.4 + 0.6 * depth;` | Increase `0.4` for bigger back covers, decrease for smaller |
| Brightness of the back covers | `draw()` → `brightness(0.75 + 0.25 * depth)` | Increase `0.75` for brighter |
| How high the back row sits | `layout()` → `ry = Math.round(width * 1.6 * CONFIG.lift)` | Increase `1.6` to move it up |
| Space from the left/right edges | `layout()` → `rx = Math.min(stageWidth / 2 - width * 0.4, 560)` | Increase `0.4` to pull the ring inwards |
| Gap between covers | `data-max` on the div, or `--na-w` | Fewer books or a smaller size |

### c) Configure with `window.OURLIB_NA` (before the script)
If you prefer not to use attributes on the div, this also works:

```html
<script>
  window.OURLIB_NA = {
    arrivalsReport: 35,
    branchesReport: 34,
    brand: "#b71c1c",
    max: 20,
    lift: 1.2,
    container: "#ourlib-new-arrivals"
  };
</script>
<script src="https://mayursonar0601.github.io/cdn/new_arrival_carrousel.js?v=3"></script>
```

Values written as `data-*` attributes on the div take priority over these settings.

---

## 6. Updating

1. Replace `new_arrival_carrousel.js` in the GitHub repo and **commit**.
2. Wait 1-2 minutes (the "pages build and deployment" run in the Actions tab should turn green).
3. Change the version in the script URL so browsers do not use the old cached file:

```html
<script src="https://mayursonar0601.github.io/cdn/new_arrival_carrousel.js?v=4"></script>
```

4. Hard-refresh the page with **Ctrl + Shift + R**.

> Bump the number on every update (`?v=3` → `?v=4` → `?v=5`). This makes every library pick up the new code immediately.

---

## 7. Troubleshooting

First open **F12 → Console** on the page.

| What you see | What it means / what to do |
|---|---|
| Nothing appears | Is the div on the page? Is the script below the div? In the Console, check `window.__ourlibNewArrivalsLoaded` (it should be `true`) |
| Only plain text of the div shows | The `<` in `<div` is missing |
| `set data-arrivals-report on ...` | The div has no `data-arrivals-report` attribute |
| `Could not load new arrivals.` | Wrong report ID, or the report fails with the parameter. Test the `svc/report` URL above in the browser |
| `Could not load libraries.` | Wrong branches report ID, or the report has no `branchcode` column |
| `No new arrivals found.` | The report returned no rows |
| `blocked due to MIME type (text/plain)` | The CDN is sending the wrong content type. Use the **GitHub Pages** URL (`mayursonar0601.github.io/cdn/...`). Do not use `raw.githubusercontent.com` or jsDelivr links |
| Old look after an update | Change the `?v=` number and press Ctrl+Shift+R |
| Covers show "No image" | Did the report return `isbn` / `imagenumber`? "No image" covers are retried after 30 minutes |

---

## 8. Quick Checklist (before adding to a new library)

- [ ] Branches report created (optional) – `branchcode` column
- [ ] New arrivals report created – `biblionumber, title, isbn, imagenumber`
- [ ] Both reports return JSON in the browser
- [ ] Div and script added to OpacMainUserBlock
- [ ] Script is below the div
- [ ] Hard refresh done

---

*Ourlib – Koha widgets*
