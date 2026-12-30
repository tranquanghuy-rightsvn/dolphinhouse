// Static-site generator for the Dolphin House clone.
// Replaces runtime JS templating (js/common.js, js/shop.js, js/product.js) with
// real static HTML written at build time, using clean (extensionless, trailing-slash)
// URLs that mirror dolphinhouse.vn's actual permalink structure.
import { mkdirSync, writeFileSync, rmSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDataFile } from "./lib/load-data.mjs";
import { loadCms } from "./lib/cms-data.mjs";
import { smartHead } from "./lib/smart.mjs";
import { bannerPicture } from "./lib/responsive-images.mjs";
import { sizeAttrs, addImageSizes, missingImages } from "./lib/image-size.mjs";
import {
  page,
  productCardHtml,
  formatVnd,
  categoryUrl,
  brandSlug,
  brandUrl,
  SITE_URL,
  absUrl,
  stripHtml,
  truncate,
  breadcrumbLd,
  faqLd,
  faqSectionHtml,
  socialLinksHtml,
  SOCIAL_LINKS,
  metaDescription,
  seoTitle,
  stripEmojiInHeadings,
  ORG_ID,
  socialUrls,
} from "./lib/partials.mjs";
import { buildBlogListing, buildBlogPosts, buildBlogTaxonomies, buildGioiThieu, buildLienHe, buildVideos, buildSimplePage } from "./lib/blog.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIRS = [
  "cua-hang",
  "danh-muc",
  "san-pham",
  "thuong-hieu",
  "tin-tuc",
  "danh-muc-tin-tuc",
  "tag",
  "videos",
  "gioi-thieu",
  "lien-he",
  "ho-tro-khach-hang",
  "hinh-thuc-thanh-toan",
  "hinh-thuc-van-chuyen",
  "he-thong-dai-ly",
  "chinh-sach-bao-mat",
  "dieu-khoan-su-dung",
  "cam-ket-chat-luong",
  "chinh-sach-bao-hanh-doi-tra",
  "gio-hang",
  "thanh-toan",
]; // regenerated fresh every build
// Products, categories, news and videos are CMS-managed (../data/**.json).
const { PRODUCTS, CATEGORIES, CATEGORY_META, BLOG_POSTS } = loadCms();
// The homepage curation blocks stay hand-maintained in the repo (not in the CMS).
const { HOME_HERO_MENU, HOME_BRANDS, HOME_BLOCKS } = loadDataFile(join(ROOT, "js/data/home-new.data.js"));

const PER_PAGE = 16;

// Every `index.html` written through here is a real crawlable route — its
// URL path is recorded for sitemap.xml generation at the end of the build.
// `lastmod` (YYYY-MM-DD) is the date the page's content last changed — never the
// build date, which made every URL look new on every build (audit T1). Pages
// with no reliable date simply carry no <lastmod>. A page that tells robots
// `noindex` is never listed in the sitemap: that would ask Google to index a
// page we told it not to.
const generatedPaths = [];
const lastmodByPath = new Map();
function write(relPath, html, lastmod) {
  const full = join(ROOT, relPath);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, html);
  if (relPath.endsWith("index.html")) {
    const urlPath = "/" + relPath.slice(0, -"index.html".length);
    if (/<meta name="robots" content="noindex/.test(html)) return;
    generatedPaths.push(urlPath);
    if (lastmod) lastmodByPath.set(urlPath, lastmod);
  }
}

// Latest real edit date among a set of records (products → `modified`, posts →
// `modifiedIso`/`dateIso`), "" when none of them has one.
function latestDate(records) {
  let best = "";
  for (const r of records) {
    const d = r.modified || r.modifiedIso || r.dateIso || "";
    if (d > best) best = d;
  }
  return best;
}

function legacyHref(href) {
  if (href === "index.html") return "/";
  if (href === "cua-hang.html") return "/cua-hang/";
  let m = href.match(/^danh-muc\.html\?slug=(.+)$/);
  if (m) {
    const cat = CATEGORIES.find((c) => c.slug === m[1]);
    return cat ? categoryUrl(cat, CATEGORIES) : `/danh-muc/${m[1]}/`;
  }
  m = href.match(/^san-pham\.html\?slug=(.+)$/);
  if (m) return `/san-pham/${m[1]}/`;
  return href;
}

// Recursive: a category page lists everything below it, however deep the tree
// goes. Only two levels exist today, so a one-level lookup happened to give the
// same answer — it would silently drop products the day a third level appears.
function getCategoryDescendantSlugs(slug) {
  const cat = CATEGORIES.find((c) => c.slug === slug);
  if (!cat) return [slug];
  const slugs = [slug];
  const walk = (parentId) => {
    for (const child of CATEGORIES.filter((c) => c.parent === parentId)) {
      if (slugs.includes(child.slug)) continue; // guard against a cyclic parent
      slugs.push(child.slug);
      walk(child.id);
    }
  };
  walk(cat.id);
  return slugs;
}

function productsForCategory(slug) {
  const slugs = getCategoryDescendantSlugs(slug);
  return PRODUCTS.filter((p) => p.categories.some((c) => slugs.includes(c.slug)));
}

// dolphinhouse.vn has no separate WooCommerce brand-term export locally, so
// the brand list (matching the live product_brand-sitemap.xml exactly, one
// entry per brand actually used by a product) is derived straight from
// PRODUCTS.brand_names rather than a hand-maintained data file.
function getBrands() {
  const names = new Map();
  for (const p of PRODUCTS) {
    for (const name of p.brand_names || []) {
      if (!names.has(brandSlug(name))) names.set(brandSlug(name), name);
    }
  }
  return [...names.entries()]
    .map(([slug, name]) => ({ slug, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

function productsForBrand(name) {
  return PRODUCTS.filter((p) => (p.brand_names || []).includes(name));
}

// ---------- Home page ----------
const HOME_FAQ = [
  {
    question: "Dolphin House có những sản phẩm gia dụng nào?",
    answer:
      "Dolphin House bán đồ gia dụng chính hãng, đa dạng dụng cụ nhà bếp, điện gia dụng và thiết bị thông minh từ hơn 60 thương hiệu. Chế độ bảo hành áp dụng theo từng sản phẩm, và Dolphin House tư vấn theo đúng nhu cầu của từng gia đình.",
  },
  {
    question: "Đặt hàng tại Dolphin House như thế nào?",
    answer:
      'Chọn sản phẩm, bấm "Thêm vào giỏ hàng" rồi vào giỏ hàng để tiến hành thanh toán, hoặc gọi trực tiếp hotline 086 639 3892 để được tư vấn và đặt hàng nhanh.',
  },
  {
    question: "Dolphin House giao hàng khu vực nào, mất bao lâu?",
    answer:
      'Dolphin House giao hàng toàn quốc, thời gian giao phụ thuộc khu vực và sản phẩm. Chi tiết tại trang <a href="/hinh-thuc-van-chuyen/">Hình thức vận chuyển</a>.',
  },
  {
    question: "Dolphin House hỗ trợ những hình thức thanh toán nào?",
    answer:
      'Hỗ trợ thanh toán khi nhận hàng (COD) và chuyển khoản ngân hàng. Xem đầy đủ tại trang <a href="/hinh-thuc-thanh-toan/">Hình thức thanh toán</a>.',
  },
  {
    question: "Sản phẩm mua tại Dolphin House có được bảo hành, đổi trả không?",
    answer:
      'Có. Mỗi sản phẩm có thời hạn bảo hành theo nhà sản xuất và được đổi trả nếu lỗi kỹ thuật. Chi tiết tại trang <a href="/chinh-sach-bao-hanh-doi-tra/">Chính sách bảo hành - đổi trả</a>.',
  },
];

function buildHome() {
  const retailMenu = HOME_HERO_MENU.map(
    (m) => `
    <a class="dh-home-retail-menu-item" href="/danh-muc/${m.slug}/">
      <span class="dh-home-retail-menu-index">${m.n}</span>
      <span class="dh-home-retail-menu-copy"><strong>${m.t}</strong><small>${m.s}</small></span>
      <span class="dh-home-retail-menu-arrow">→</span>
    </a>`
  ).join("");

  const brandsGrid = HOME_BRANDS.map(
    (b) => `<a class="dh-home-brand-link" href="${brandUrl(b.t)}"><strong>${b.t}</strong><small>${b.s}</small></a>`
  ).join("");

  // Capped at 8 (design target) — only 5 real posts exist today, so the
  // slider just plays those 5; it fills up automatically as more posts are
  // added later, no code change needed.
  const latestPosts = BLOG_POSTS.slice(0, 8);
  const newsCardHtml = (p) => `
    <article class="dh-home-news-card">
      <a class="blog-card-thumb" href="/${p.slug}/"><img src="${p.heroImg}" alt="${p.title}"${sizeAttrs(p.heroImg)} loading="lazy" decoding="async"></a>
      <div class="blog-card-body">
        <a class="blog-card-title" href="/${p.slug}/">${p.title}</a>
        <div class="blog-card-date">Ngày cập nhật <strong>${p.date}</strong></div>
        ${p.excerpt ? `<p class="blog-card-excerpt">${p.excerpt}</p>` : ""}
      </div>
    </article>`;
  // Track is the card list duplicated once — js/news-slider.js steps through
  // it one card per click and silently rewinds by one set's width whenever
  // it crosses into the duplicate, so next/prev both loop forever.
  const newsTrackHtml = latestPosts.map(newsCardHtml).join("") + latestPosts.map(newsCardHtml).join("");

  // Every shelf is full width and pulls live products from its own category —
  // the "Danh mục con" / "Gợi ý trong nhóm" sidebars were dropped at the
  // client's request (HOME_BLOCKS still carries `sideTitle`/`links`, now unused,
  // and the hand-picked `items` are only a fallback for a category with none).
  // Whether a shelf can actually slide depends on how many cards fit at the
  // current width, which only the browser knows: 4 products need no sliding at
  // 5-up on a desktop but do at 1-up on a phone. So any shelf with something to
  // loop through ships as a slider and js/shelf-slider.js decides per
  // breakpoint, hiding the controls while everything already fits.
  const SHELF_SIZE = 10;
  const shelfItem = (p) => ({
    slug: p.slug,
    title: p.name,
    img: p.images[0] ? p.images[0].src : "",
    price: formatVnd(p.prices.price),
    rawPrice: p.prices.price,
    size: defaultSizeName(p),
    in_stock: p.in_stock !== false,
    del: p.on_sale && p.prices.regular_price !== p.prices.price ? formatVnd(p.prices.regular_price) : null,
  });

  function shelfCardHtml(p) {
    const safeName = p.title.replace(/"/g, "&quot;");
    // Hand-curated blocks carry the price as a formatted string, live ones as a number.
    const rawPrice = p.rawPrice != null ? p.rawPrice : (p.price || "").replace(/[^\d]/g, "");
    return `
          <div class="dh-home-category-product${p.in_stock === false ? " is-out-of-stock" : ""}">
            <a class="dh-home-category-product-link" href="/san-pham/${p.slug}/">
              ${p.in_stock === false ? '<span class="stock-out-badge">Hết hàng</span>' : ""}
              <img src="${p.img}" alt="${safeName}"${sizeAttrs(p.img)} loading="lazy" decoding="async">
              <span class="dh-home-category-product-body">
                <strong>${p.title}</strong>
                ${p.del ? `<del>${p.del}</del>` : ""}
                <span class="dh-home-category-product-price">${p.price}</span>
              </span>
            </a>
            <button type="button" class="dh-cart-add-btn"${p.in_stock === false ? " disabled" : ""} data-slug="${p.slug}" data-name="${safeName}" data-size="${p.size || ""}" data-price="${rawPrice}" data-image="${p.img}" aria-label="Thêm ${safeName} vào giỏ hàng">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="21" r="1"></circle><circle cx="20" cy="21" r="1"></circle><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path></svg>
            </button>
          </div>`;
  }

  const blocks = HOME_BLOCKS.map((blk) => {
    const slugMatch = blk.more.match(/slug=([^&]+)/);
    const catSlug = slugMatch ? slugMatch[1] : null;
    const live = (catSlug ? productsForCategory(catSlug) : []).map(shelfItem);
    // The scraped catalogue leaves some categories almost empty (products were
    // never assigned to them), so a shelf with nothing to show falls back to the
    // hand-picked list in HOME_BLOCKS rather than displaying a single lonely
    // card. Assigning the categories in the admin makes the live list win again.
    const displayItems = (live.length > 1 ? live : blk.items.length ? blk.items : live).slice(0, SHELF_SIZE);
    const isSlider = displayItems.length > 1;
    // One set of cards only: js/shelf-slider.js clones it to build the loop, so
    // the page ships 10 cards per shelf rather than 20.
    const cardsHtml = displayItems.map(shelfCardHtml).join("");
    return `
    <section class="dh-home-category-block">
      <div class="dh-home-shelf-heading">
        <h2>${blk.title}</h2>
        <a href="${legacyHref(blk.more)}">Xem thêm →</a>
      </div>
      <div class="dh-home-shelf-body dh-home-shelf-body--full">
        ${isSlider ? `
        <div class="dh-home-shelf-slider">
          <button type="button" class="dh-shelf-nav dh-shelf-prev" aria-label="Sản phẩm trước"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg></button>
          <div class="dh-home-shelf-viewport">
            <div class="dh-home-shelf-track">${cardsHtml}</div>
          </div>
          <button type="button" class="dh-shelf-nav dh-shelf-next" aria-label="Sản phẩm tiếp"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg></button>
        </div>` : `
        <div class="dh-home-shelf-products dh-home-shelf-products--five">${cardsHtml}
        </div>`}
      </div>
    </section>`;
  }).join("");
  const bodyMain = `
<main>
  <div class="container">
    <div class="dh-home-head">
      <div>
        <h1>Dolphin House – Gia dụng thông minh cho gia đình hiện đại</h1>
        <p>Khám phá các nhóm sản phẩm được chọn lọc cho căn bếp, việc nhà và không gian sống — mỗi danh mục có lối đi riêng để bạn tìm nhanh hơn.</p>
      </div>
      <a class="link-arrow" href="/cua-hang/">Xem toàn bộ cửa hàng →</a>
    </div>

    <section class="dh-home-retail-top">
      <div class="dh-home-retail-menu">
        <div class="dh-home-retail-menu-head">
          <small>Khám phá Dolphin House</small>
          <strong>Chọn theo nhu cầu của gia đình</strong>
        </div>
        <div class="dh-home-retail-menu-list">${retailMenu}</div>
      </div>
      <div class="dh-home-retail-hero">
        <div class="dh-home-retail-hero-media">
          ${bannerPicture({
            src: "/assets/images/products/joseph-rack-851690-grounded.webp",
            alt: "Góc bếp gọn gàng với đồ gia dụng Dolphin House",
            loading: "eager",
            fetchpriority: "high",
            width: 1400,
            height: 933,
          })}
        </div>
        <div class="dh-home-retail-hero-copy">
          <small>Góc chọn đồ của Dolphin House</small>
          <h2>Nhà gọn hơn, mỗi ngày nhẹ hơn</h2>
          <p>Từ căn bếp đến góc phòng khách, những món đồ được chọn vì công dụng thật và cảm giác dùng dễ chịu.</p>
          <a href="/cua-hang/">Xem toàn bộ sản phẩm →</a>
        </div>
      </div>
    </section>

    <section class="dh-home-brands">
      <div class="dh-home-brands-head">
        <div>
          <strong>Thương hiệu được chọn lọc</strong>
          <span>Những cái tên quen thuộc trong căn bếp và không gian sống của gia đình.</span>
        </div>
        <a class="link-arrow" href="/cua-hang/">Xem tất cả sản phẩm →</a>
      </div>
      <div class="dh-home-brands-grid">${brandsGrid}</div>
    </section>

    <div id="home-blocks">${blocks}</div>

    <section class="dh-home-brands">
      <div class="dh-home-brands-head">
        <div>
          <strong>Tin tức Dolphin House</strong>
          <span>Kinh nghiệm chọn đồ gia dụng và mẹo chăm sóc không gian sống mới nhất.</span>
        </div>
        <a class="link-arrow" href="/tin-tuc/">Xem tất cả bài viết →</a>
      </div>
      <div class="dh-home-news-slider">
        <button type="button" class="dh-news-nav dh-news-prev" aria-label="Bài trước"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg></button>
        <div class="dh-home-news-viewport">
          <div class="dh-home-news-track">${newsTrackHtml}</div>
        </div>
        <button type="button" class="dh-news-nav dh-news-next" aria-label="Bài tiếp"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg></button>
      </div>
    </section>

    ${faqSectionHtml(HOME_FAQ)}
  </div>
</main>`;

  // Audit G1. `sameAs` lists only real profiles (partials SOCIAL_LINKS) and is
  // omitted while there are none. legalName/taxID go here once the business
  // registration exists (audit G3).
  const sameAs = socialUrls();
  const orgLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORG_ID,
    name: "Dolphin House",
    alternateName: "dolphinhouse.vn",
    url: `${SITE_URL}/`,
    logo: absUrl("/assets/images/site/dolphin-house-logo-320x100-1.webp"),
    description: "Dolphin House bán đồ gia dụng thông minh, thiết bị nhà bếp và điện gia dụng, giao hàng toàn quốc.",
    email: "dolphinhouse.vn@gmail.com",
    telephone: "+84-86-639-3892",
    ...(sameAs.length ? { sameAs } : {}),
    address: {
      "@type": "PostalAddress",
      streetAddress: "S219 Đại Dương 8, Vinhomes Ocean Park",
      addressLocality: "Gia Lâm",
      addressRegion: "Hà Nội",
      addressCountry: "VN",
    },
    contactPoint: {
      "@type": "ContactPoint",
      telephone: "+84-86-639-3892",
      contactType: "customer service",
      areaServed: "VN",
      availableLanguage: "vi",
    },
  };
  const websiteLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    creator: { "@type": "Organization", "@id": "https://web100.vn/#organization", name: "Web100", url: "https://web100.vn/" },
    name: "Dolphin House",
    url: `${SITE_URL}/`,
    publisher: { "@id": ORG_ID },
    potentialAction: {
      "@type": "SearchAction",
      target: `${SITE_URL}/cua-hang/?q={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };

  write(
    "index.html",
    page({
      title: "Dolphin House – Gia dụng chính hãng, nâng tầm không gian sống",
      description: "Gia dụng chính hãng, bảo hành theo từng sản phẩm, tư vấn đúng nhu cầu từng nhà: đa dạng đồ bếp, điện gia dụng và thiết bị thông minh tại Dolphin House.",
      path: "/",
      categories: CATEGORIES,
      activePath: "/",
      bodyMain,
      extraScripts: ["/js/site.js", "/js/news-slider.js", "/js/shelf-slider.js"],
      jsonLd: [orgLd, websiteLd, faqLd(HOME_FAQ)],
    }),
    latestDate([...PRODUCTS, ...BLOG_POSTS])
  );
}

// ---------- Listing (shop + category), with static pagination ----------
function paginationHtml(basePath, totalPages, currentPage) {
  if (totalPages <= 1) return "";
  const pageHref = (p) => (p === 1 ? basePath : `${basePath}page/${p}/`);
  // Every page number is linked (audit L2): with "1 … 4" the products on the
  // skipped pages were several clicks deep and rarely crawled. The largest
  // listing has ~13 pages, so the full row stays short.
  let html = "";
  if (currentPage > 1) html += `<a href="${pageHref(currentPage - 1)}" rel="prev" aria-label="Trang trước">←</a>`;
  for (let p = 1; p <= totalPages; p++) {
    html += p === currentPage ? `<span class="current" aria-current="page">${p}</span>` : `<a href="${pageHref(p)}">${p}</a>`;
  }
  if (currentPage < totalPages) html += `<a href="${pageHref(currentPage + 1)}" rel="next" aria-label="Trang sau">→</a>`;
  return html;
}

// basePath must end with "/". Emits one static page per pagination page.
// `banner`/`description` are real per-category content — most categories have
// neither on the live site (only heading + product grid), which is faithfully
// reproduced here rather than filled in with invented copy.
function buildListing({
  basePath,
  title,
  pageTitle,
  metaDescriptionOverride,
  description,
  banner,
  activePath,
  products,
  breadcrumbCurrent,
  breadcrumbHref,
  breadcrumbHrefLabel,
  embedJsonId,
  robots,
  introHtml = "",
  bottomHtml = "",
}) {
  const lastmod = latestDate(products);
  // Every listing page gets a real meta description: explicit override first,
  // then the term description when there is one, otherwise a generated one
  // from the title — never left blank, unlike the visible description block.
  const metaDescriptionBase =
    metaDescriptionOverride ||
    (description
      ? metaDescription(description)
      : `${title} chính hãng tại Dolphin House — giao hàng toàn quốc, tư vấn tận tâm, đổi trả theo chính sách.`);
  const listingImage = banner || (products[0] && products[0].images[0] && products[0].images[0].src) || undefined;
  const totalPages = Math.max(1, Math.ceil(products.length / PER_PAGE));
  for (let currentPage = 1; currentPage <= totalPages; currentPage++) {
    const start = (currentPage - 1) * PER_PAGE;
    const pageItems = products.slice(start, start + PER_PAGE);
    const from = products.length === 0 ? 0 : start + 1;
    const to = Math.min(start + PER_PAGE, products.length);

    const grid = pageItems.length
      ? `<div class="product-grid" id="product-listing">${pageItems.map(productCardHtml).join("")}</div>`
      : `<p class="empty-state" id="empty-msg">Không tìm thấy sản phẩm phù hợp. <a class="link-arrow" href="/cua-hang/">Xem tất cả sản phẩm →</a></p>`;

    const breadcrumb = breadcrumbHref
      ? `<a href="/">Trang chủ</a> / <a href="${breadcrumbHref}">${breadcrumbHrefLabel}</a> / <span>${breadcrumbCurrent}</span>`
      : `<a href="/">Trang chủ</a> / ${breadcrumbCurrent}`;

    const bodyMain = `
<main class="container listing-page">
  <nav class="breadcrumb">${breadcrumb}</nav>
  ${banner ? `<div class="listing-banner"><img src="${banner}" alt="Banner danh mục ${title}"${sizeAttrs(banner)} loading="eager"></div>` : ""}
  <div class="listing-main">
    <h1 class="listing-title">${title}</h1>
    ${description ? `<div class="listing-description">${description}</div>` : ""}
    ${introHtml}
    <div class="shop-toolbar">
      <p id="result-count">Hiển thị ${from}–${to} của ${products.length} sản phẩm</p>
      <select id="sort-select">
        <option value="default">Sắp xếp mặc định</option>
        <option value="latest">Sắp xếp theo mới nhất</option>
        <option value="price-asc">Sắp xếp theo giá: thấp đến cao</option>
        <option value="price-desc">Sắp xếp theo giá: cao đến thấp</option>
      </select>
    </div>
    <div id="listing-dynamic" data-base="${basePath}" data-page="${currentPage}">
    ${grid}
    <nav class="pagination" id="pagination">${paginationHtml(basePath, totalPages, currentPage)}</nav>
    </div>${currentPage === 1 && bottomHtml ? `\n${bottomHtml}` : ""}
  </div>
</main>
<script type="application/json" id="${embedJsonId}">${JSON.stringify(products.map(compactProduct))}</script>`;

    const outPath = currentPage === 1 ? `${basePath}index.html` : `${basePath}page/${currentPage}/index.html`;
    const resolvedTitle = currentPage === 1 ? pageTitle || `${title} | Dolphin House` : `${title} – Trang ${currentPage} | Dolphin House`;
    const breadcrumbItems = [
      { name: "Trang chủ", url: "/" },
      ...(breadcrumbHref ? [{ name: breadcrumbHrefLabel, url: breadcrumbHref }] : []),
      { name: breadcrumbCurrent, url: outPath.replace(/index\.html$/, "") },
    ];
    write(
      outPath.replace(/^\//, ""),
      page({
        title: resolvedTitle,
        description: metaDescriptionBase,
        path: outPath.replace(/index\.html$/, ""),
        image: listingImage,
        categories: CATEGORIES,
        activePath,
        bodyMain,
        extraScripts: ["/js/site.js", "/js/listing.js"],
        jsonLd: [breadcrumbLd(breadcrumbItems)],
        robots,
      }),
      lastmod
    );
  }
}

// Some products use the size picker for colours ("Đỏ", "Vàng", "Xanh lá"), and
// the page labelled them "Kích cỡ" (audit O6). Until the CMS has a variant-type
// field, a picker whose every option is a colour name is labelled "Màu sắc".
// Every word of an option (codes in brackets ignored) must be a colour word or
// a colour modifier: "Xám nhạt (70575)", "Trắng chuôi vàng", "Tím (Pink)".
const COLOR_VOCAB = new Set(
  ("màu đỏ vàng xanh lá dương ngọc rêu navy mint olive lam đen trắng xám ghi hồng phấn tím cam nâu be kem bạc đồng " +
    "gold silver black white red blue green grey gray pink cream nhạt đậm sữa pastel bóng nhám ánh kim chuôi viền nắp và")
    .split(" ")
);
function isColorName(name) {
  const words = name.replace(/\([^)]*\)/g, " ").replace(/[\/,+&-]/g, " ").trim().split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => COLOR_VOCAB.has(w));
}
function variantKind(sizes) {
  if (!sizes.length) return "";
  const names = sizes.map((sz) => String(sz.name).replace(/&amp;/g, "&").trim().toLowerCase());
  return names.every(isColorName) ? "color" : "size";
}

// Sizes are optional per product; the first one is the price shown everywhere
// outside the product page (see lib/cms-data.mjs), so it is also the size a
// card's add-to-cart button uses — the visitor gets what the price said.
function defaultSizeName(p) {
  return p.sizes && p.sizes.length ? p.sizes[0].name : "";
}

// Trimmed fields the client-side sort re-render actually needs (keeps the
// embedded JSON small instead of shipping full WooCommerce payloads).
function compactProduct(p) {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    img: p.images[0] ? p.images[0].src : "",
    price: p.prices.price,
    regular_price: p.prices.regular_price,
    on_sale: p.on_sale,
    sku: p.sku,
    brands: p.brand_names || [],
    size: defaultSizeName(p),
    // Only shipped when false, so the embedded/search JSON stays as small as before.
    ...(p.in_stock === false ? { in_stock: false } : {}),
  };
}

// Text reaches the generators already HTML-escaped (see lib/cms-data.mjs), which
// is right for markup but wrong inside a JSON file the client matches against
// and prints with textContent: a product named `Nồi "A & B"` must be searchable
// by typing the ampersand, not `&amp;`.
function plainText(value) {
  return String(value == null ? "" : value)
    .replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

// Every page carries the header search box, so the suggestion list is fetched
// from here on demand (once, on the first keystroke) instead of being embedded
// in all 214 pages.
function buildSearchIndex() {
  write(
    "search-index.json",
    JSON.stringify(
      PRODUCTS.map((p) => {
        const c = compactProduct(p);
        return { ...c, name: plainText(c.name), sku: plainText(c.sku), brands: c.brands.map(plainText), size: plainText(c.size) };
      })
    )
  );
}

function buildShop() {
  buildListing({
    basePath: "/cua-hang/",
    title: "Cửa hàng gia dụng thông minh",
    description: "Khám phá đồ gia dụng thông minh, thiết bị bếp, điện gia dụng và tiện ích nhà cửa được Dolphin House chọn lọc cho gia đình hiện đại.",
    activePath: "/cua-hang/",
    products: PRODUCTS,
    breadcrumbCurrent: "Cửa hàng gia dụng thông minh",
    embedJsonId: "listing-data",
  });
}

// Optional SEO enhancements for key category and brand landing pages where
// the default `<title>` ("Name | Dolphin House") is too brief or the page
// benefits from buying guides and internal links to editorial articles.
const CATEGORY_SEO = {
  "noi-gang-trang-men": {
    pageTitle: "Nồi gang tráng men Moos, GKÖCH dùng bếp từ | Dolphin House",
    metaDescription:
      "Nồi gang tráng men Moos, GKÖCH chính hãng dùng bếp từ, giữ nhiệt sâu, không cần tôi dầu. Đủ cỡ 16cm–26cm, tư vấn tận tâm, giao toàn quốc tại Dolphin House.",
    bottomHtml: `
    <section class="listing-bottom-guide tinymce">
      <h2>Cẩm nang chọn và dùng nồi gang tráng men</h2>
      <p>Nếu bạn đang phân vân cỡ nồi phù hợp bếp từ hoặc muốn tìm hiểu kỹ hơn về chất liệu gang tráng men trước khi chọn mẫu, hãy tham khảo các bài viết chi tiết từ Dolphin House:</p>
      <ul>
        <li><a href="/cach-chon-noi-gang-trang-men-dung-bep-tu/">Cách chọn nồi gang tráng men dùng bếp từ: 5 điểm chính cần lưu ý</a> — chọn đường kính đáy khớp vòng từ, mặt đáy phẳng, màu lòng men và cách tăng nhiệt bền men.</li>
        <li><a href="/tai-sao-noi-gang-trang-men-duoc-tin-dung/">Vì sao nồi gang tráng men được nhiều người tin dùng?</a> — tổng hợp các loại nồi gang tráng men phổ biến và 6 tiêu chí tạo nên giá trị sử dụng lâu dài.</li>
        <li><a href="/noi-gang-la-gi/">Nồi gang là gì? Phân biệt nồi gang thô và nồi gang tráng men</a> — bản chất hợp kim gang đúc và ưu nhược điểm từng dòng.</li>
        <li><a href="/noi-gang-nau-mon-gi-ngon/">Nồi gang nấu món gì ngon?</a> — gợi ý các món kho, hầm, súp và áp chảo tận dụng tối đa khả năng giữ nhiệt sâu.</li>
        <li>Tìm hiểu hai thương hiệu nồi gang đang phân phối: <a href="/hang-moos/">Hãng Moos của nước nào?</a> và <a href="/hang-gkoch/">Hãng GKÖCH của nước nào?</a></li>
      </ul>
    </section>`,
  },
};

const BRAND_SEO = {
  moos: {
    pageTitle: "Nồi gang tráng men Moos chính hãng | Dolphin House",
    metaDescription:
      "Nồi gang tráng men Moos chính hãng tại Dolphin House: đủ cỡ 16cm đến 26cm (Atiso, Quả bí, Cà chua, Marmite, ND142, ND143) dùng bếp từ, bảo hành đầy đủ.",
    introHtml: `
    <div class="listing-description">
      <p><strong>Moos</strong> nổi bật với dòng nồi gang đúc nguyên khối tráng men sứ dùng mọi loại bếp kể cả bếp từ và lò nướng, đa dạng từ các mẫu mini tạo hình bày bàn ăn (búp atiso, quả bí, quả cà chua) đến nồi tròn ND143/ND142 và dáng Marmite lòng bầu sâu. <a href="/hang-moos/">Tìm hiểu chi tiết về hãng Moos →</a></p>
    </div>`,
    bottomHtml: `
    <section class="listing-bottom-guide tinymce">
      <h2>Bảng chọn nhanh 6 mẫu nồi gang tráng men Moos</h2>
      <p>Mọi mẫu nồi gang tráng men Moos tại Dolphin House đều dùng được trên bếp từ, bếp gas, bếp hồng ngoại và lò nướng. Bảng dưới giúp bạn đối chiếu nhanh đường kính, dung tích và nhu cầu nấu theo số người ăn:</p>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Mẫu nồi gang Moos</th>
              <th>Đường kính &amp; dung tích</th>
              <th>Điểm nổi bật</th>
              <th>Khẩu phần phù hợp</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><a href="/san-pham/noi-gang-atiso-mini-moos-by-fine-16cm/">Búp atiso Moos ND60 16cm</a></td>
              <td>16cm (mini)</td>
              <td>Tạo hình cánh atiso 3D, núm vàng đồng, 2 màu Đỏ mận &amp; Xanh lá</td>
              <td>1–2 người (kho quẹt, cháo, cá kho mẻ nhỏ)</td>
            </tr>
            <tr>
              <td><a href="/san-pham/noi-gang-bi-moos-mini-16cm/">Quả bí Moos CIPP-16 16cm</a></td>
              <td>16cm · 1 lít (sâu 7cm)</td>
              <td>Tạo hình quả bí ngô, 4 màu Đỏ mận, Đỏ tươi, Xanh lá, Trắng</td>
              <td>1–2 người (chiên ngập dầu gọn, kho, hầm mini)</td>
            </tr>
            <tr>
              <td><a href="/san-pham/noi-gang-moos-nd143-20cm/">Nồi tròn Moos ND143 20cm</a></td>
              <td>20cm</td>
              <td>Dáng tròn cổ điển bản Limited, núm vàng đồng, 3 màu Đỏ đô, Xanh rêu, Hồng baby</td>
              <td>2–4 người (nấu cơm, kho mặn, canh hằng ngày)</td>
            </tr>
            <tr>
              <td><a href="/san-pham/noi-gang-marmite-moos-20cm-26cm/">Dáng Marmite Moos ND101 / ND141</a></td>
              <td>20cm (2L) &amp; 26cm (4L)</td>
              <td>Thân thố bầu không góc đáy, lòng men đen mờ dễ khuấy súp, cháo, lẩu</td>
              <td>2–3 người (20cm) hoặc 4–6 người (26cm)</td>
            </tr>
            <tr>
              <td><a href="/san-pham/noi-gang-ca-chua-moos/">Quả cà chua Moos 21cm</a></td>
              <td>Lòng 21cm (phủ bì ~27cm) · 3,2 lít</td>
              <td>Tạo hình quả cà chua đỏ bóng nổi bật trên bàn ăn, nắp kín giữ ẩm</td>
              <td>3–5 người (bò sốt vang, súp cà chua, hầm)</td>
            </tr>
            <tr>
              <td><a href="/san-pham/noi-gang-moos-nd142-24cm-limited/">Nồi tròn Moos ND142 24cm</a></td>
              <td>24cm · 3,7 lít</td>
              <td>Nắp đúc gai tự tưới ẩm, nặng xấp xỉ 4kg, 4 màu Đỏ đô, Mận, Hồng baby, Trắng kem</td>
              <td>4–6 người (hầm gà vịt, kho thịt trứng, nồi lẩu gia đình)</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>Ngoài 6 dòng nồi gang tráng men chủ lực, Moos còn có <a href="/san-pham/set-18-doi-dua-soi-thuy-tinh-hoang-gia-moos-duc/">set 18 đôi đũa sợi thủy tinh hoàng gia</a> đồng bộ cho bàn ăn gia đình.</p>
      <h2>Bài viết nên đọc trước khi chọn nồi gang Moos</h2>
      <ul>
        <li><a href="/hang-moos/">Hãng Moos của nước nào? Đánh giá tổng quan các dòng nồi gang Moos</a></li>
        <li><a href="/cach-chon-noi-gang-trang-men-dung-bep-tu/">Cách chọn nồi gang tráng men dùng bếp từ: 5 điểm chính cần lưu ý</a></li>
        <li><a href="/tai-sao-noi-gang-trang-men-duoc-tin-dung/">Vì sao nồi gang tráng men được nhiều người tin dùng?</a></li>
        <li><a href="/noi-gang-nau-mon-gi-ngon/">Nồi gang nấu món gì ngon?</a> · <a href="/danh-muc/do-dung-nha-bep/noi-gang-trang-men/">Xem tất cả nồi gang tráng men (Moos &amp; GKÖCH)</a></li>
      </ul>
    </section>`,
  },
};

function buildCategories() {
  for (const cat of CATEGORIES) {
    const products = productsForCategory(cat.slug);
    const meta = CATEGORY_META[cat.slug] || {};
    const seo = CATEGORY_SEO[cat.slug] || {};
    const parent = cat.parent !== 0 ? CATEGORIES.find((c) => c.id === cat.parent) : null;
    buildListing({
      basePath: categoryUrl(cat, CATEGORIES),
      title: cat.name,
      pageTitle: seo.pageTitle,
      metaDescriptionOverride: seo.metaDescription,
      description: meta.description || null,
      banner: meta.banner || null,
      activePath: "/danh-muc/",
      products,
      breadcrumbCurrent: cat.name,
      breadcrumbHref: parent ? categoryUrl(parent, CATEGORIES) : undefined,
      breadcrumbHrefLabel: parent ? parent.name : undefined,
      embedJsonId: "listing-data",
      bottomHtml: seo.bottomHtml || "",
    });
  }
}

// dolphinhouse.vn's /thuong-hieu/<slug>/ archives have no banner/description
// of their own (verified live) — just a heading + product grid, same as the
// bare category pages, so this reuses buildListing() unchanged. Breadcrumb
// nests under a new /thuong-hieu/ directory page (see buildBrandsIndex) so
// all 54 brand pages are reachable from a real internal link, not just the
// homepage's 10 featured cards + sitemap.xml.
// A brand page with only one or two products is a thin, near-empty grid, so
// it stays crawlable (links followed) but out of the index and the sitemap
// (audit T3). Exception: a brand we wrote a guide about (post slug
// `hang-<brand>`) is worth indexing regardless — and links to that guide.
const BRAND_MIN_PRODUCTS = 3;
function brandGuidePost(brand) {
  return BLOG_POSTS.find((p) => p.slug === `hang-${brand.slug}`) || null;
}

function buildBrands() {
  for (const brand of getBrands()) {
    const products = productsForBrand(brand.name);
    const guide = brandGuidePost(brand);
    const seo = BRAND_SEO[brand.slug] || {};
    const indexable = products.length >= BRAND_MIN_PRODUCTS || !!guide;
    const defaultIntro = guide ? `<p class="listing-guide-link"><a class="link-arrow" href="/${guide.slug}/">Tìm hiểu về hãng ${brand.name} →</a></p>` : "";
    buildListing({
      robots: indexable ? undefined : "noindex, follow",
      introHtml: seo.introHtml || defaultIntro,
      bottomHtml: seo.bottomHtml || "",
      basePath: `/thuong-hieu/${brand.slug}/`,
      title: brand.name,
      pageTitle: seo.pageTitle,
      metaDescriptionOverride: seo.metaDescription,
      activePath: "/thuong-hieu/",
      products,
      breadcrumbCurrent: brand.name,
      breadcrumbHref: "/thuong-hieu/",
      breadcrumbHrefLabel: "Thương hiệu",
      embedJsonId: "listing-data",
    });
  }
}

// Directory/hub page listing every brand — without this, 44 of the 54 brand
// pages had zero inbound internal links (only reachable via sitemap.xml).
function buildBrandsIndex() {
  const brands = getBrands();
  const cards = brands
    .map((b) => {
      const count = productsForBrand(b.name).length;
      return `<a class="dh-home-brand-link" href="/thuong-hieu/${b.slug}/"><strong>${b.name}</strong><small>${count} sản phẩm</small></a>`;
    })
    .join("");
  const bodyMain = `
<main class="container listing-page">
  <nav class="breadcrumb"><a href="/">Trang chủ</a> / <span>Thương hiệu</span></nav>
  <h1 class="listing-title">Thương hiệu</h1>
  <div class="listing-description"><p>Toàn bộ ${brands.length} thương hiệu chính hãng đang được Dolphin House phân phối, từ đồ bếp châu Âu đến thiết bị gia dụng thông minh.</p></div>
  <div class="dh-home-brands-grid">${cards}</div>
</main>`;
  write(
    "thuong-hieu/index.html",
    page({
      title: "Thương hiệu | Dolphin House",
      description: `Danh sách ${brands.length} thương hiệu chính hãng tại Dolphin House: đồ bếp, điện gia dụng và tiện ích nhà cửa từ các thương hiệu uy tín trong và ngoài nước.`,
      path: "/thuong-hieu/",
      categories: CATEGORIES,
      activePath: "/thuong-hieu/",
      bodyMain,
      extraScripts: ["/js/site.js"],
      jsonLd: [breadcrumbLd([{ name: "Trang chủ", url: "/" }, { name: "Thương hiệu", url: "/thuong-hieu/" }])],
    })
  );
}

// ---------- Product detail ----------
// "Mua sắm an tâm" box in the product page's right column. Desktop: a short
// list plus one hotline. Tablet/mobile: three compact tiles so the description
// starts right after the buy area (see .trust-box rules in styles.css).
// `short` is the tile label used on narrow screens.
const TRUST_ITEMS = [
  { icon: "✓", text: "Giao hàng toàn quốc", short: "Giao toàn quốc" },
  { icon: "✓", text: "Bảo hành chính hãng", short: "Bảo hành chính hãng" },
  { icon: "₫", text: "Thanh toán tại nhà hoặc qua thẻ", short: "Thanh toán khi nhận" },
];
const HOTLINE = { tel: "0866393892", label: "086 639 3892" };

function trustListHtml() {
  return `
  <aside class="trust-box" aria-label="Mua sắm an tâm">
    <p class="trust-box-title">Mua sắm an tâm</p>
    <ul class="trust-box-list">
      ${TRUST_ITEMS.map(
        (it) => `<li><span class="trust-box-icon" aria-hidden="true">${it.icon}</span><span class="trust-box-text">${it.text}</span><span class="trust-box-short">${it.short}</span></li>`
      ).join("")}
    </ul>
    <p class="trust-box-hotline"><span class="trust-box-ask">Cần tư vấn<span class="trust-box-ask-long"> trước khi đặt hàng</span>?</span> <a href="tel:${HOTLINE.tel}">${HOTLINE.label}</a></p>
    <div class="trust-box-social">
      <span>Theo dõi Dolphin House</span>
      <div class="trust-box-social-links">
              ${socialLinksHtml(18)}
      </div>
    </div>
  </aside>`;
}
const FACEBOOK_URL = SOCIAL_LINKS.find((s) => s.name === "Facebook").href;

// "Sản phẩm tương tự" (audit L3). Candidates in order of closeness: same
// subcategory → same parent category → same brand → other shared category. Within a tier, in-stock
// first, then the products that have been linked the fewest times so far in
// this build — so links spread across the whole catalogue instead of always
// pointing at the first few products of a category. Deterministic: same data,
// same HTML.
const RELATED_COUNT = 8;
const SAME_BRAND_COUNT = 4;
const inlinks = new Map();
function stableHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
// Some top-level categories cut across the others ("Gia dụng châu Âu" holds
// cast-iron pots and bathroom taps alike), so sharing one says little. The
// categories that matter most are a product's subcategories, then the parents
// of those subcategories; its other top-level categories come last.
function categoryRanks(p) {
  const child = new Set();
  const primaryTop = new Set();
  const tops = [];
  for (const { slug } of p.categories) {
    const c = CATEGORIES.find((x) => x.slug === slug);
    if (!c) continue;
    if (c.parent) {
      child.add(slug);
      const parent = CATEGORIES.find((x) => x.id === c.parent);
      if (parent) primaryTop.add(parent.slug);
    } else tops.push(slug);
  }
  if (!child.size) tops.forEach((t) => primaryTop.add(t));
  const otherTop = new Set(tops.filter((t) => !primaryTop.has(t)));
  return { child, primaryTop, otherTop };
}
function familyOf(p) {
  const fam = new Set();
  for (const { slug } of p.categories) {
    fam.add(slug);
    const c = CATEGORIES.find((x) => x.slug === slug);
    const parent = c && c.parent ? CATEGORIES.find((x) => x.id === c.parent) : null;
    if (parent) fam.add(parent.slug);
  }
  return fam;
}
function rankAndTake(product, candidates, tierOf, count) {
  const picked = candidates
    .map((p) => ({ p, tier: tierOf(p) }))
    .filter((x) => x.tier < 9)
    .sort(
      (a, b) =>
        a.tier - b.tier ||
        (a.p.in_stock === false) - (b.p.in_stock === false) ||
        (inlinks.get(a.p.slug) || 0) - (inlinks.get(b.p.slug) || 0) ||
        stableHash(product.slug + a.p.slug) - stableHash(product.slug + b.p.slug)
    )
    .slice(0, count)
    .map((x) => x.p);
  for (const p of picked) inlinks.set(p.slug, (inlinks.get(p.slug) || 0) + 1);
  return picked;
}
function pickRelated(product) {
  const mine = categoryRanks(product);
  const brand = product.brand_names[0];
  const others = PRODUCTS.filter((p) => p.slug !== product.slug);
  const close = rankAndTake(
    product,
    others,
    (p) => {
      const fam = familyOf(p);
      if ([...mine.child].some((s) => fam.has(s))) return 0;
      if ([...mine.primaryTop].some((s) => fam.has(s))) return 1;
      if (brand && p.brand_names.includes(brand)) return 2;
      if ([...mine.otherTop].some((s) => fam.has(s))) return 3;
      return 9;
    },
    RELATED_COUNT
  );
  // A product alone in its category and brand still gets a few cards.
  return close.length ? close : rankAndTake(product, others, () => 0, 4);
}
// "Sản phẩm khác của <thương hiệu>" (audit L4): the same brand, minus what is
// already in the block above.
function pickSameBrand(product, brandName, exclude) {
  const skip = new Set([product.slug, ...exclude.map((p) => p.slug)]);
  return rankAndTake(
    product,
    PRODUCTS.filter((p) => !skip.has(p.slug) && p.brand_names.includes(brandName)),
    () => 0,
    SAME_BRAND_COUNT
  );
}

function buildProducts() {
  for (const product of PRODUCTS) {
    const cat = product.categories[0];
    const catFull = cat ? CATEGORIES.find((c) => c.slug === cat.slug) : null;
    const catHref = catFull ? categoryUrl(catFull, CATEGORIES) : null;
    const isSale = product.on_sale && product.prices.regular_price !== product.prices.price;
    const priceHtml = isSale
      ? `<span class="price-old">${formatVnd(product.prices.regular_price)}</span> ${formatVnd(product.prices.price)}`
      : formatVnd(product.prices.price);
    // Optional sizes, each with its own price. The first is pre-selected, which
    // is also the price shown on cards and in search, so the product page opens
    // on exactly the figure that brought the visitor here.
    const sizes = product.sizes || [];
    const variantLabel = variantKind(sizes) === "color" ? "Màu sắc" : "Kích cỡ";
    const sizeRowHtml = sizes.length
      ? `
        <div class="size-row" id="size-row">
          <span class="size-row-label">${variantLabel}:</span>
          <div class="size-options" role="group" aria-label="Chọn ${variantLabel.toLowerCase()}">
            ${sizes
              .map(
                (sz, i) => `<button type="button" class="size-option${i === 0 ? " is-active" : ""}" aria-pressed="${i === 0}" data-size="${sz.name}" data-price="${sz.price}" data-regular="${sz.regular_price}">${sz.name}</button>`
              )
              .join("")}
          </div>
        </div>`
      : "";
    const images = product.images.length ? product.images : [{ src: "", alt: product.name }];
    const safeName = product.name.replace(/"/g, "&quot;");
    const inStock = product.in_stock !== false;

    const related = pickRelated(product);
    const brandName = product.brand_names[0];
    const sameBrand = brandName ? pickSameBrand(product, brandName, related) : [];

    const bodyMain = `
<main class="container">
  <nav class="breadcrumb">
    <a href="/">Trang chủ</a>${catHref ? ` / <a href="${catHref}">${cat.name}</a>` : ""} / <span>${product.name}</span>
  </nav>
  <div id="product-root">
    <div class="product-detail">
      <div>
        <div class="gallery-main${inStock ? "" : " is-out-of-stock"}">${inStock ? "" : '<span class="stock-out-badge">Hết hàng</span>'}<img id="gallery-main-img" src="${images[0].src}" alt="${images[0].alt}"${sizeAttrs(images[0].src)} fetchpriority="high"></div>
        <div class="gallery-thumbs" id="gallery-thumbs">
          ${images.map((im, i) => `<img src="${im.thumbnail || im.src}" data-full="${im.src}" alt="${im.alt}"${sizeAttrs(im.thumbnail || im.src)} loading="lazy" decoding="async" class="${i === 0 ? "active" : ""}">`).join("")}
        </div>
      </div>

      <div class="summary">
        <h1>${product.name}</h1>
        <button class="copy-name-btn" id="copy-name-btn" data-name="${product.name.replace(/"/g, "&quot;")}">Sao chép tên</button>
        <div class="price-block" id="price-block">${priceHtml}</div>
        <div class="stock-status ${inStock ? "in-stock" : "out-of-stock"}">Tình trạng: <strong>${inStock ? "Còn hàng" : "Hết hàng"}</strong></div>
        ${sizeRowHtml}
        <div class="short-desc">${product.short_description || ""}</div>
        <div class="qty-row">
          <div class="qty-input">
            <button type="button" id="qty-minus"${inStock ? "" : " disabled"}>-</button>
            <input type="text" id="qty-value" value="1"${inStock ? "" : " disabled"}>
            <button type="button" id="qty-plus"${inStock ? "" : " disabled"}>+</button>
          </div>
          <button class="btn-purple" id="add-to-cart-btn" data-slug="${product.slug}" data-name="${product.name.replace(/"/g, "&quot;")}" data-size="${defaultSizeName(product)}" data-price="${product.prices.price}" data-image="${images[0].src}"${inStock ? "" : " disabled"}>${inStock ? "Thêm vào giỏ hàng" : "Hết hàng"}</button>
          <button type="button" class="btn-gray" id="contact-modal-trigger">Liên hệ</button>
        </div>
        <a class="btn-orange" href="tel:0866393892">
          MUA NGAY
          <small>Gọi điện xác nhận và giao hàng tận nơi</small>
        </a>
        <div class="summary-meta">
          ${product.sku ? `<div>SKU: <strong>${product.sku}</strong></div>` : ""}
          ${catHref ? `<div>Danh mục: <a href="${catHref}">${cat.name}</a></div>` : ""}
          ${product.brand_names.length ? `<div>Thương hiệu: ${product.brand_names.map((b) => `<a href="${brandUrl(b)}">${b}</a>`).join(", ")}</div>` : ""}
        </div>
        <a class="chat-fb-btn" href="${FACEBOOK_URL}" target="_blank" rel="noopener noreferrer">💬 Chat Facebook tư vấn — phản hồi nhanh</a>
      </div>

      ${trustListHtml()}
    </div>

    <section class="description-section">
      <span class="description-tab-head">MÔ TẢ SẢN PHẨM</span>
      <div class="description-body" id="description-body">
        ${addImageSizes(stripEmojiInHeadings(product.description)) || "<p>Đang cập nhật mô tả sản phẩm.</p>"}
        <div class="description-fade"></div>
      </div>
      <button class="expand-toggle" id="expand-toggle">Xem thêm ▼</button>
    </section>

    <section class="section related-section">
      <h2>Sản phẩm tương tự</h2>
      <div class="product-grid" id="related-grid">${related.map(productCardHtml).join("")}</div>
      ${catHref ? `<p class="related-more"><a class="link-arrow" href="${catHref}">Xem tất cả ${cat.name} →</a></p>` : ""}
    </section>
    ${sameBrand.length ? `
    <section class="section related-section">
      <h2>Sản phẩm khác của ${brandName}</h2>
      <div class="product-grid">${sameBrand.map(productCardHtml).join("")}</div>
      <p class="related-more"><a class="link-arrow" href="${brandUrl(brandName)}">Xem tất cả sản phẩm ${brandName} →</a></p>
    </section>` : ""}
  </div>

  <div class="dh-modal-overlay" id="contact-modal-overlay" hidden>
    <div class="dh-modal" role="dialog" aria-modal="true" aria-labelledby="contact-modal-title">
      <button type="button" class="dh-modal-close" id="contact-modal-close" aria-label="Đóng">✕</button>
      <h2 id="contact-modal-title" class="dh-modal-title">Liên hệ mua hàng</h2>
      <p class="dh-modal-hotline">Hotline: <strong>086 6393 892</strong></p>

      <div class="dh-modal-product">
        <img src="${images[0].src}" alt="${safeName}"${sizeAttrs(images[0].src)} loading="lazy">
        <div class="dh-modal-product-body">
          <strong>${product.name}</strong>
          <span>${formatVnd(product.prices.price)}</span>
        </div>
      </div>

      <!-- Gửi thông tin: chưa nối backend thật (làm sau) — hiện chỉ demo ở UI. -->
      <form id="contact-modal-form">
        <input type="hidden" name="product_slug" value="${product.slug}">
        <input type="hidden" name="product_name" value="${safeName}">
        <div class="form-row form-row--split">
          <div><input type="text" name="name" placeholder="Họ và tên" required></div>
          <div><input type="tel" name="phone" placeholder="Số điện thoại" required></div>
        </div>
        <div class="form-row"><input type="email" name="email" placeholder="Email"></div>
        <div class="form-row"><textarea name="message" rows="4" placeholder="Tin nhắn"></textarea></div>
        <button type="submit" class="btn-purple dh-modal-submit">Gửi thông tin</button>
      </form>
    </div>
  </div>
</main>`;

    const path = `/san-pham/${product.slug}/`;
    const metaDesc =
      metaDescription(product.short_description) || metaDescription(product.description) || `${product.name} tại Dolphin House.`;
    const breadcrumbItems = [
      { name: "Trang chủ", url: "/" },
      ...(catHref ? [{ name: cat.name, url: catHref }] : []),
      { name: product.name, url: path },
    ];
    const productLd = {
      "@context": "https://schema.org",
      "@type": "Product",
      name: product.name,
      image: images.filter((im) => im.src).map((im) => absUrl(im.src)),
      "@id": `${absUrl(path)}#product`,
      description: metaDesc,
      sku: product.sku || undefined,
      brand: product.brand_names.length ? { "@type": "Brand", name: product.brand_names[0] } : undefined,
      // More than one size means more than one price: describing it as a single
      // Offer would advertise a price the visitor may not get, which is exactly
      // what Google flags as a price mismatch.
      offers:
        sizes.length > 1
          ? {
              "@type": "AggregateOffer",
              url: absUrl(path),
              priceCurrency: "VND",
              lowPrice: String(Math.min(...sizes.map((sz) => Number(sz.price) || 0))),
              highPrice: String(Math.max(...sizes.map((sz) => Number(sz.price) || 0))),
              offerCount: sizes.length,
              availability: `https://schema.org/${inStock ? "InStock" : "OutOfStock"}`,
              itemCondition: "https://schema.org/NewCondition",
              seller: { "@type": "Organization", "@id": ORG_ID, name: "Dolphin House" },
            }
          : {
              "@type": "Offer",
              url: absUrl(path),
              priceCurrency: "VND",
              price: product.prices.price,
              availability: `https://schema.org/${inStock ? "InStock" : "OutOfStock"}`,
              itemCondition: "https://schema.org/NewCondition",
              seller: { "@type": "Organization", "@id": ORG_ID, name: "Dolphin House" },
            },
    };

    write(
      `san-pham/${product.slug}/index.html`,
      page({
        title: seoTitle(product.name),
        description: metaDesc,
        path,
        image: images[0] && images[0].src,
        type: "product",
        categories: CATEGORIES,
        bodyMain,
        extraScripts: ["/js/site.js", "/js/product-interactive.js"].concat(product.smartCss != null ? ["/js/smart.js"] : []),
        extraHead: smartHead(product.smartCss),
        jsonLd: [productLd, breadcrumbLd(breadcrumbItems)],
      }),
      product.modified
    );
  }
}

// Cart contents are client-only (localStorage, no real backend) — this page
// is just a shell; js/site.js fills #cart-page-root in from the cart data
// the same way the header dropdown does.
function buildCartPage() {
  const bodyMain = `
<main class="container listing-page">
  <nav class="breadcrumb"><a href="/">Trang chủ</a> / <span>Giỏ hàng</span></nav>
  <h1 class="listing-title">Giỏ hàng của bạn</h1>
  <div id="cart-page-root">
    <div id="cart-page-items" class="cart-page-items"></div>
    <div id="cart-page-empty" class="cart-page-empty">
      <p>Giỏ hàng của bạn đang trống.</p>
      <a class="link-arrow" href="/cua-hang/">Xem cửa hàng →</a>
    </div>
    <div id="cart-page-summary" class="cart-page-summary">
      <div class="cart-page-total">Tổng cộng: <strong id="cart-page-total-amount">0 ₫</strong></div>
      <a href="/thanh-toan/" class="btn-purple checkout-place-order">Tiến hành thanh toán</a>
    </div>
  </div>
</main>`;
  write(
    "gio-hang/index.html",
    page({
      title: "Giỏ hàng của bạn | Dolphin House",
      description: "Xem lại sản phẩm trong giỏ hàng và tiến hành đặt mua tại Dolphin House.",
      path: "/gio-hang/",
      categories: CATEGORIES,
      bodyMain,
      extraScripts: ["/js/site.js"],
      jsonLd: [breadcrumbLd([{ name: "Trang chủ", url: "/" }, { name: "Giỏ hàng", url: "/gio-hang/" }])],
      robots: "noindex, follow",
    })
  );
}

// /thanh-toan/ — content cloned from the live WooCommerce checkout
// (dolphinhouse.vn/thanh-toan/): coupon toggle, billing form with tỉnh/phường
// cascading select (js/vn-address.js + assets/area/), order summary + payment
// method, "Đặt hàng". The "Giao hàng đến một địa chỉ khác?" toggle from the
// original is intentionally omitted. The bank-transfer description was
// replaced (per request) with real account-holder info + the site's QR
// image (assets/images/site/qr.png) — no real payment integration, the
// transfer content just carries a client-generated order code (js/checkout.js).
// Header/footer are unchanged (page()).
function buildCheckoutPage() {
  const bodyMain = `
<main class="container listing-page">
  <nav class="breadcrumb"><a href="/">Trang chủ</a> / <span>Thanh toán</span></nav>
  <h1 class="listing-title">Thanh toán</h1>

  <div id="checkout-success" class="checkout-success" hidden>
    <p class="checkout-success-title">✓ Đặt hàng thành công!</p>
    <p>Cảm ơn bạn đã đặt hàng tại Dolphin House. Chúng tôi sẽ gọi điện xác nhận đơn hàng trong thời gian sớm nhất.</p>
    <p>Mã đơn hàng của bạn: <strong id="checkout-order-code"></strong></p>
    <a class="link-arrow" href="/cua-hang/">Tiếp tục mua sắm →</a>
  </div>

  <div class="checkout-coupon">
    <a href="#" id="coupon-toggle-link">Bạn có mã ưu đãi? <span>Ấn vào đây để nhập mã</span></a>
    <div id="coupon-form" class="checkout-coupon-form" hidden>
      <input type="text" placeholder="Mã ưu đãi">
      <button type="button" class="btn-outline">Áp dụng</button>
    </div>
  </div>

  <form id="checkout-form" class="checkout-grid">
    <div id="checkout-form-section" class="checkout-billing">
      <h3>Thông tin thanh toán</h3>
      <div class="form-row">
        <label for="billing-name">Họ và tên <span class="required">*</span></label>
        <input type="text" id="billing-name" name="name" autocomplete="name" required>
      </div>
      <div class="form-row form-row--split">
        <div>
          <label for="billing-phone">Số điện thoại <span class="required">*</span></label>
          <input type="tel" id="billing-phone" name="phone" autocomplete="tel" required>
        </div>
        <div>
          <label for="billing-email">Địa chỉ email <span class="required">*</span></label>
          <input type="email" id="billing-email" name="email" autocomplete="email" required>
        </div>
      </div>
      <div class="form-row form-row--split">
        <div>
          <label>Tỉnh/Thành phố <span class="required">*</span></label>
          <select id="billing-province" required></select>
        </div>
        <div>
          <label>Phường/Xã <span class="required">*</span></label>
          <select id="billing-ward" required disabled></select>
        </div>
      </div>
      <div class="form-row">
        <label for="billing-address">Địa chỉ <span class="required">*</span></label>
        <input type="text" id="billing-address" name="address" autocomplete="street-address" required>
      </div>
      <div class="form-row">
        <label for="billing-note">Ghi chú đơn hàng (tuỳ chọn)</label>
        <textarea id="billing-note" name="note" rows="4" placeholder="Ghi chú về đơn hàng, ví dụ: thời gian hay chỉ dẫn địa điểm giao hàng chi tiết hơn."></textarea>
      </div>
      <!-- Bot trap: hidden by .hp-field in css/styles.css and left empty by humans. -->
      <div class="hp-field"><label>Đừng điền ô này<input type="text" id="checkout-hp" name="_hp" tabindex="-1" autocomplete="off"></label></div>
    </div>

    <div id="checkout-order-section" class="checkout-order">
      <h3>Đơn hàng của bạn</h3>
      <table class="checkout-order-table">
        <thead><tr><th>Sản phẩm</th><th>Tạm tính</th></tr></thead>
        <tbody id="checkout-order-items"></tbody>
        <tfoot>
          <tr><th>Tạm tính</th><td id="checkout-order-subtotal">0 ₫</td></tr>
          <tr><th>Vận chuyển</th><td>Miễn phí giao hàng</td></tr>
          <tr class="checkout-order-total-row"><th>Tổng</th><td id="checkout-order-total">0 ₫</td></tr>
        </tfoot>
      </table>

      <div class="checkout-payment">
        <label class="checkout-payment-option">
          <input type="radio" name="payment_method" value="bank" checked>
          <span>Chuyển khoản ngân hàng</span>
        </label>
        <div id="checkout-bank-collapse" class="checkout-bank-collapse">
          <div class="checkout-payment-desc checkout-bank">
            <div class="checkout-bank-info">
              <div><span>Ngân hàng</span><strong>TPBank</strong></div>
              <div><span>Chủ tài khoản</span><strong>PHAN ANH HAO</strong></div>
              <div><span>Số tài khoản</span><strong>0448 5808 601</strong></div>
              <div><span>Nội dung CK</span><strong class="checkout-transfer-note">Ma don hang: <span id="checkout-transfer-code"></span></strong></div>
              <p class="checkout-bank-note">Lưu ý khi thanh toán nhớ điền đúng mã đơn hàng. Đơn hàng sẽ được giao sau khi thanh toán được xác nhận.</p>
            </div>
            <div class="checkout-bank-qr">
              <img src="/assets/images/site/qr.png" alt="Mã QR chuyển khoản TPBank" width="128" height="128">
              <small>Quét mã để chuyển khoản</small>
            </div>
          </div>
        </div>
        <label class="checkout-payment-option">
          <input type="radio" name="payment_method" value="cod">
          <span>Trả tiền mặt khi nhận hàng</span>
        </label>
      </div>

      <button type="submit" id="place-order-btn" class="btn-purple checkout-place-order">Đặt hàng</button>
      <p id="checkout-error" class="checkout-error" hidden></p>
    </div>
  </form>
</main>`;
  write(
    "thanh-toan/index.html",
    page({
      title: "Thanh toán | Dolphin House",
      description: "Hoàn tất thông tin giao hàng và đặt mua sản phẩm tại Dolphin House.",
      path: "/thanh-toan/",
      categories: CATEGORIES,
      bodyMain,
      extraScripts: ["/js/site.js", "/js/vn-address.js", "/js/cms-config.js", "/js/checkout.js"],
      jsonLd: [breadcrumbLd([{ name: "Trang chủ", url: "/" }, { name: "Thanh toán", url: "/thanh-toan/" }])],
      robots: "noindex, follow",
    })
  );
}

// Root-level directories that are NOT build output (never touched by clean()).
const NON_BUILD_DIRS = new Set(["assets", "css", "js", "docs", "scripts", "admin", "admin-gas"]);

function clean() {
  for (const d of [...OUT_DIRS, ...BLOG_POSTS.map((p) => p.slug)]) {
    const full = join(ROOT, d);
    if (existsSync(full)) rmSync(full, { recursive: true, force: true });
  }
  pruneOrphanPostDirs();
}

// Blog posts live at the site root (`/<slug>/`), so deleting one in the CMS would
// otherwise leave its page online — and indexable — forever: clean() above only
// knows about posts that still exist. Anything at the root holding an index.html
// that is neither build output nor a current post is a leftover of a deleted post.
function pruneOrphanPostDirs() {
  const keep = new Set([...OUT_DIRS, ...BLOG_POSTS.map((p) => p.slug), ...NON_BUILD_DIRS]);
  for (const entry of readdirSync(ROOT, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".") || keep.has(entry.name)) continue;
    if (!existsSync(join(ROOT, entry.name, "index.html"))) continue;
    rmSync(join(ROOT, entry.name), { recursive: true, force: true });
    console.log(`Removed page of a deleted post: /${entry.name}/`);
  }
}

// robots.txt + sitemap.xml, generated from every route actually written this
// build (see `write()`) — pagination pages beyond page 1 are excluded (Google
// treats them as fine to crawl via in-page links; keeping them out of the
// sitemap avoids diluting it with near-duplicate listing pages).
// Cart/checkout carry no unique indexable content (client-only, personalized,
// empty by default) — marked noindex in their own page() call, kept out of
// the sitemap here too so we don't ask Google to index a page we told it not to.
const NOINDEX_PATHS = ["/gio-hang/", "/thanh-toan/"];
// /feed.xml (RSS 2.0, 20 newest posts) and /llms.txt (a plain Markdown map of
// the site for AI assistants) — audit G8. Both are rebuilt from the same data
// as the pages, so they can never list something the site does not have.
function xmlEsc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function buildFeedAndLlms() {
  const plain = (s) => String(s || "").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const rfc822 = (iso) => new Date(`${iso}T08:00:00+07:00`).toUTCString();
  const posts = BLOG_POSTS.slice(0, 20);
  const items = posts
    .map((p) => {
      const url = absUrl(`/${p.slug}/`);
      return `    <item>
      <title>${xmlEsc(plain(p.title))}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <pubDate>${rfc822(p.dateIso)}</pubDate>
      <description>${xmlEsc(metaDescription(p.excerpt || p.body, 300))}</description>
    </item>`;
    })
    .join("\n");
  writeFileSync(
    join(ROOT, "feed.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Tin tức Dolphin House</title>
    <link>${SITE_URL}/tin-tuc/</link>
    <atom:link href="${SITE_URL}/feed.xml" rel="self" type="application/rss+xml"/>
    <description>Kinh nghiệm chọn đồ gia dụng, mẹo dùng và bảo quản thiết bị nhà bếp từ Dolphin House.</description>
    <language>vi</language>
${posts.length ? `    <lastBuildDate>${rfc822(latestDate(posts))}</lastBuildDate>\n` : ""}${items}
  </channel>
</rss>
`
  );

  const roots = CATEGORIES.filter((c) => c.parent === 0);
  const catLines = roots
    .map((r) => {
      const kids = CATEGORIES.filter((c) => c.parent === r.id);
      const head = `- [${plain(r.name)}](${absUrl(categoryUrl(r, CATEGORIES))}): ${productsForCategory(r.slug).length} sản phẩm`;
      return [head, ...kids.map((k) => `  - [${plain(k.name)}](${absUrl(categoryUrl(k, CATEGORIES))})`)].join("\n");
    })
    .join("\n");
  const postLines = BLOG_POSTS.map((p) => `- [${plain(p.title)}](${absUrl(`/${p.slug}/`)})${p.excerpt ? `: ${metaDescription(p.excerpt, 200)}` : ""}`).join("\n");
  const policies = [
    ["Chính sách bảo hành & đổi trả", "/chinh-sach-bao-hanh-doi-tra/"],
    ["Chính sách vận chuyển", "/hinh-thuc-van-chuyen/"],
    ["Hình thức thanh toán", "/hinh-thuc-thanh-toan/"],
    ["Cam kết chất lượng", "/cam-ket-chat-luong/"],
    ["Chính sách bảo mật", "/chinh-sach-bao-mat/"],
    ["Điều khoản sử dụng", "/dieu-khoan-su-dung/"],
  ]
    .map(([t, u]) => `- [${t}](${absUrl(u)})`)
    .join("\n");
  writeFileSync(
    join(ROOT, "llms.txt"),
    `# Dolphin House

> Dolphin House (dolphinhouse.vn) bán đồ gia dụng thông minh, thiết bị nhà bếp và điện gia dụng, giao hàng toàn quốc.

- Địa chỉ: S219 Đại Dương 8, Vinhomes Ocean Park, Gia Lâm, Hà Nội
- Hotline: 086 639 3892
- Email: dolphinhouse.vn@gmail.com
- Cửa hàng: ${absUrl("/cua-hang/")} (${PRODUCTS.length} sản phẩm)
- Thương hiệu: ${absUrl("/thuong-hieu/")}

## Danh mục sản phẩm

${catLines}

## Bài viết

${postLines}

## Chính sách

${policies}
`
  );
}

function buildRobotsAndSitemap() {
  const urls = generatedPaths
    .filter((p) => !p.includes("/page/") && !NOINDEX_PATHS.includes(p))
    .sort()
    .map((p) => {
      const lm = lastmodByPath.get(p);
      return `  <url><loc>${absUrl(p)}</loc>${lm ? `<lastmod>${lm}</lastmod>` : ""}</url>`;
    })
    .join("\n");
  writeFileSync(join(ROOT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
  // Cloudflare's managed robots.txt prepends its own `User-agent: *` group, so
  // repeating one here produced two groups for the same agent (audit T8).
  // A file with no group at all already means "everything allowed".
  writeFileSync(join(ROOT, "robots.txt"), `Sitemap: ${SITE_URL}/sitemap.xml\n`);
}

// Static hosts (Cloudflare Pages/Netlify/Vercel) serve this file automatically
// for any unmatched route. Not part of generatedPaths/sitemap.xml — it's a
// fallback, not an indexable canonical page.
function build404() {
  const bodyMain = `
<main class="container blog-page">
  <div class="page-article" style="text-align:center;padding:60px 0;">
    <h1 class="page-title">404 — Không tìm thấy trang</h1>
    <p>Trang bạn tìm không tồn tại hoặc đã được di chuyển.</p>
    <p><a class="link-arrow" href="/">Về trang chủ →</a> &nbsp; <a class="link-arrow" href="/cua-hang/">Xem cửa hàng →</a></p>
  </div>
</main>`;
  writeFileSync(
    join(ROOT, "404.html"),
    page({
      title: "Không tìm thấy trang | Dolphin House",
      description: "Trang bạn tìm không tồn tại hoặc đã được di chuyển. Quay lại trang chủ Dolphin House để tiếp tục mua sắm.",
      categories: CATEGORIES,
      bodyMain,
      extraScripts: ["/js/site.js"],
      robots: "noindex, nofollow",
    })
  );
}

clean();
buildHome();
buildShop();
buildCategories();
buildBrandsIndex();
buildBrands();
buildProducts();
buildSearchIndex();
buildBlogListing(write, CATEGORIES);
buildBlogPosts(write, CATEGORIES);
buildBlogTaxonomies(write, CATEGORIES);
buildGioiThieu(write, CATEGORIES);
buildLienHe(write, CATEGORIES);
buildVideos(write, CATEGORIES);

// FAQ per policy/help page — grounded in that page's own body content (see
// scripts/data/*.body.html), not invented, so the FAQPage JSON-LD stays accurate.
const POLICY_FAQ = {
  hoTroKhachHang: [
    {
      question: "Dolphin House hỗ trợ khách hàng vào những thời điểm nào?",
      answer: "Dolphin House hỗ trợ khách hàng cả trước và sau khi mua: tư vấn chọn sản phẩm phù hợp nhu cầu, hỗ trợ trong quá trình đặt hàng, và đồng hành sau khi nhận hàng.",
    },
    {
      question: "Tôi có thể nhờ tư vấn chọn sản phẩm phù hợp không?",
      answer: "Có. Bạn gửi nhu cầu sử dụng, diện tích không gian, ngân sách dự kiến hoặc sản phẩm đang phân vân, đội ngũ Dolphin House sẽ gợi ý phương án phù hợp thay vì chỉ đẩy sản phẩm có sẵn.",
    },
    {
      question: "Sau khi mua hàng, Dolphin House hỗ trợ những gì?",
      answer: "Xác nhận tình trạng hàng trước khi giao, hướng dẫn thanh toán - giao nhận - kiểm tra hàng, hỗ trợ đổi trả theo chính sách từng sản phẩm, và hỗ trợ thông tin bảo hành, phụ kiện, cách sử dụng.",
    },
  ],
  hinhThucThanhToan: [
    {
      question: "Dolphin House hỗ trợ những hình thức thanh toán nào?",
      answer: "Thanh toán khi nhận hàng (COD) nếu sản phẩm và khu vực giao hàng hỗ trợ, chuyển khoản ngân hàng theo thông tin được Dolphin House xác nhận, hoặc thanh toán trực tuyến qua các cổng thanh toán khả dụng trên website.",
    },
    {
      question: "Có hỗ trợ thanh toán khi nhận hàng (COD) không?",
      answer: "Có, với những sản phẩm và khu vực giao hàng hỗ trợ hình thức này.",
    },
    {
      question: "Đơn hàng giá trị cao cần lưu ý gì khi thanh toán?",
      answer: "Khách hàng nên liên hệ trước để được xác nhận tồn kho, chính sách vận chuyển và điều kiện bảo hành trước khi thanh toán.",
    },
  ],
  hinhThucVanChuyen: [
    {
      question: "Dolphin House có giao hàng toàn quốc không?",
      answer: "Có, Dolphin House hỗ trợ giao hàng toàn quốc. Thời gian và phí vận chuyển phụ thuộc kích thước sản phẩm, địa chỉ nhận hàng và đối tác vận chuyển tại từng thời điểm.",
    },
    {
      question: "Quy trình giao nhận hàng diễn ra như thế nào?",
      answer: "Xác nhận đơn hàng và thông tin nhận hàng trước khi gửi, đóng gói phù hợp với từng nhóm sản phẩm (đặc biệt đồ điện và hàng dễ trầy xước), gửi mã vận đơn khi bàn giao cho đơn vị vận chuyển, và khuyến khích khách kiểm tra ngoại quan khi nhận hàng.",
    },
    {
      question: "Sản phẩm cồng kềnh hoặc giá trị cao được vận chuyển ra sao?",
      answer: "Dolphin House sẽ tư vấn phương án giao phù hợp để hạn chế rủi ro trong quá trình vận chuyển.",
    },
  ],
  heThongDaiLy: [
    {
      question: "Dolphin House hợp tác với những nhóm đối tác nào?",
      answer: "Showroom nội thất/thiết bị bếp/đồ gia dụng, đơn vị thiết kế thi công căn hộ - homestay - nhà phố, tư vấn viên sản phẩm gia dụng cao cấp, và doanh nghiệp cần quà tặng tiện ích cho khách hàng, nhân viên, đối tác.",
    },
    {
      question: "Làm sao để đăng ký hợp tác làm đại lý với Dolphin House?",
      answer: 'Gửi thông tin qua trang <a href="/lien-he/">Liên hệ</a> để Dolphin House trao đổi chính sách hợp tác phù hợp.',
    },
    {
      question: "Thông tin liên hệ hợp tác đại lý của Dolphin House là gì?",
      answer: "Địa chỉ S219 Đại Dương 8, Vinhomes Ocean Park, Gia Lâm, Hà Nội; hotline 086 639 3892; email dolphinhouse.vn@gmail.com.",
    },
  ],
  camKetChatLuong: [
    {
      question: "Sản phẩm tại Dolphin House có phải hàng chính hãng không?",
      answer: "Có. Mọi sản phẩm đều là hàng chính hãng, có nguồn gốc rõ ràng từ nhà phân phối hoặc nhập khẩu trực tiếp — không kinh doanh hàng trôi nổi, hàng nhái.",
    },
    {
      question: "Dolphin House cam kết những gì về chất lượng sản phẩm?",
      answer: "100% sản phẩm chính hãng, đầy đủ tem nhãn và giấy tờ liên quan (nếu có); kiểm tra kỹ tình trạng sản phẩm trước khi giao; tư vấn đúng nhu cầu sử dụng; và hỗ trợ đổi trả nếu sản phẩm lỗi kỹ thuật từ nhà sản xuất.",
    },
    {
      question: "Nếu phát hiện sản phẩm không đúng cam kết thì làm sao?",
      answer: 'Liên hệ ngay hotline <strong>086 639 3892</strong> hoặc email <strong>dolphinhouse.vn@gmail.com</strong> kèm hình ảnh/video thực tế để được hỗ trợ nhanh nhất.',
    },
  ],
  chinhSachBaoHanhDoiTra: [
    {
      question: "Thời gian đổi trả sản phẩm tại Dolphin House là bao lâu?",
      answer: "Trong vòng 15 ngày nếu sản phẩm lỗi kỹ thuật do nhà sản xuất, với điều kiện sản phẩm còn nguyên tem nhãn, phụ kiện đi kèm, chưa qua sử dụng làm hư hỏng, và có hoá đơn hoặc xác nhận đơn hàng từ Dolphin House.",
    },
    {
      question: "Trường hợp nào không được áp dụng đổi trả?",
      answer: "Sản phẩm hư hỏng do lỗi sử dụng sai hướng dẫn của khách hàng, hoặc sản phẩm đã hết thời hạn đổi trả theo chính sách.",
    },
    {
      question: "Sản phẩm được bảo hành trong bao lâu?",
      answer: "Thời gian và điều kiện bảo hành áp dụng theo chính sách riêng của từng hãng, thường 12–24 tháng tuỳ sản phẩm, được tư vấn cụ thể khi đặt hàng hoặc ghi trên phiếu/tem bảo hành đi kèm.",
    },
    {
      question: "Cần làm gì để yêu cầu bảo hành hoặc đổi trả?",
      answer: "Liên hệ hotline 086 639 3892 hoặc email dolphinhouse.vn@gmail.com, cung cấp mã đơn hàng và mô tả tình trạng sản phẩm để được hướng dẫn gửi trả hoặc lịch hẹn kiểm tra.",
    },
  ],
  chinhSachBaoMat: [
    {
      question: "Dolphin House thu thập những thông tin gì của khách hàng?",
      answer: "Họ tên, số điện thoại, địa chỉ giao hàng và email — chỉ thu thập khi khách hàng chủ động cung cấp qua form liên hệ, đặt hàng hoặc tổng đài tư vấn.",
    },
    {
      question: "Thông tin khách hàng được sử dụng vào mục đích gì?",
      answer: "Xác nhận và giao đơn hàng đúng địa chỉ, tư vấn sản phẩm phù hợp nhu cầu, hỗ trợ đổi trả/bảo hành khi cần, và thông báo chương trình ưu đãi nếu khách hàng đồng ý nhận.",
    },
    {
      question: "Thông tin của tôi có được chia sẻ cho bên thứ ba không?",
      answer: "Không, ngoại trừ mục đích vận chuyển đơn hàng. Dolphin House áp dụng các biện pháp hợp lý để ngăn chặn truy cập trái phép, mất mát hoặc rò rỉ thông tin.",
    },
    {
      question: "Tôi có thể yêu cầu chỉnh sửa hoặc xoá thông tin cá nhân không?",
      answer: "Có. Liên hệ hotline 086 639 3892 hoặc email dolphinhouse.vn@gmail.com để yêu cầu chỉnh sửa hoặc xoá thông tin cá nhân đã cung cấp.",
    },
  ],
  dieuKhoanSuDung: [
    {
      question: "Nội dung trên website Dolphin House có được sao chép lại không?",
      answer: "Không. Toàn bộ hình ảnh, mô tả sản phẩm, bài viết và thương hiệu hiển thị trên website thuộc quyền sở hữu của Dolphin House hoặc được cấp phép sử dụng hợp pháp, không được sao chép, phân phối lại khi chưa được đồng ý.",
    },
    {
      question: "Giá sản phẩm hiển thị trên website có phải là giá cuối cùng không?",
      answer: "Giá có thể thay đổi theo chương trình khuyến mãi hoặc biến động thị trường mà không cần báo trước; giá áp dụng cuối cùng là giá được xác nhận khi đặt hàng.",
    },
    {
      question: "Điều khoản sử dụng của Dolphin House có thể thay đổi không?",
      answer: "Có. Dolphin House có thể cập nhật điều khoản sử dụng theo thời gian, phiên bản mới nhất luôn được đăng tải công khai trên website.",
    },
  ],
};

buildSimplePage(write, CATEGORIES, {
  slug: "ho-tro-khach-hang",
  title: "Hỗ trợ khách hàng | Dolphin House",
  bodyFile: "ho-tro-khach-hang.body.html",
  faq: POLICY_FAQ.hoTroKhachHang,
});
buildSimplePage(write, CATEGORIES, {
  slug: "hinh-thuc-thanh-toan",
  title: "Hình thức thanh toán | Dolphin House",
  bodyFile: "hinh-thuc-thanh-toan.body.html",
  faq: POLICY_FAQ.hinhThucThanhToan,
});
buildSimplePage(write, CATEGORIES, {
  slug: "hinh-thuc-van-chuyen",
  title: "Chính sách vận chuyển | Dolphin House",
  bodyFile: "hinh-thuc-van-chuyen.body.html",
  faq: POLICY_FAQ.hinhThucVanChuyen,
});
buildSimplePage(write, CATEGORIES, {
  slug: "he-thong-dai-ly",
  title: "Hệ thống đại lý | Dolphin House",
  bodyFile: "he-thong-dai-ly.body.html",
  faq: POLICY_FAQ.heThongDaiLy,
});
buildSimplePage(write, CATEGORIES, {
  slug: "cam-ket-chat-luong",
  title: "Cam kết chất lượng sản phẩm | Dolphin House",
  bodyFile: "cam-ket-chat-luong.body.html",
  faq: POLICY_FAQ.camKetChatLuong,
});
buildSimplePage(write, CATEGORIES, {
  slug: "chinh-sach-bao-hanh-doi-tra",
  title: "Chính sách bảo hành & đổi trả | Dolphin House",
  bodyFile: "chinh-sach-bao-hanh-doi-tra.body.html",
  faq: POLICY_FAQ.chinhSachBaoHanhDoiTra,
});
buildSimplePage(write, CATEGORIES, {
  slug: "chinh-sach-bao-mat",
  title: "Chính sách bảo mật | Dolphin House",
  bodyFile: "chinh-sach-bao-mat.body.html",
  faq: POLICY_FAQ.chinhSachBaoMat,
});
buildSimplePage(write, CATEGORIES, {
  slug: "dieu-khoan-su-dung",
  title: "Điều khoản sử dụng | Dolphin House",
  bodyFile: "dieu-khoan-su-dung.body.html",
  faq: POLICY_FAQ.dieuKhoanSuDung,
});
buildCartPage();
buildCheckoutPage();
buildRobotsAndSitemap();
buildFeedAndLlms();
build404();

// Images referenced by pages but missing from html/assets (audit T6): a build
// warning, not a failure — the page still publishes, but the list shows what
// to fix in the CMS.
if (missingImages.size) {
  console.warn(`WARNING: ${missingImages.size} image(s) referenced but not found:`);
  for (const src of [...missingImages].sort()) console.warn(`  ${src}`);
}

const BRAND_COUNT = getBrands().length;
console.log(
  `Built: 1 home + shop (+pagination) + ${CATEGORIES.length} categories (+pagination) + 1 brand-index + ${BRAND_COUNT} brands (+pagination) + ${PRODUCTS.length} products + tin-tuc (+${BLOG_POSTS.length} posts + 4 danh-muc-tin-tuc + 3 tag) + gioi-thieu + lien-he + videos (+2) + 8 policy pages + sitemap.xml + robots.txt + 404.html`
);
console.log(`Sitemap: ${generatedPaths.filter((p) => !p.includes("/page/") && !NOINDEX_PATHS.includes(p)).length} URLs`);
