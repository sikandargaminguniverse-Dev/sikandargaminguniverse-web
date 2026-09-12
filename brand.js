/* =========================================================================
   SGU Brand — one source of truth for who Sikandar is.

   content/brand.json feeds:
     • every [data-brand] slot on every page (name, photo, description…)
     • the Open Graph / Twitter / canonical tags Google and chat apps read
     • Person + Organization + WebSite structured data (JSON-LD) so search
       engines connect "Sikandar" the creator with this website

   Nothing here ever invents a fact: empty fields are skipped, and the site
   URL defaults to whatever domain the visitor is actually on.
   ========================================================================= */
window.SGUBrand = (function () {
  const DATA_URL = "content/brand.json";

  const FALLBACK = {
    name: "Sikandar",
    brand: "Sikandar Gaming Universe",
    handle: "@SikandarGamingUniverse",
    jobTitle: "Social Media Creator",
    tagline: "Free games, honest deals and daily drops — welcome to the squad. 🎮",
    shortDescription: "Gaming creator behind Sikandar Gaming Universe — free games, deals, Roblox and daily drops.",
    photo: "assets/logo.png",
    logo: "assets/logo.png",
    socials: [],
    knowsAbout: [],
    facts: [],
    faq: [],
    creations: []
  };

  async function loadData() {
    try {
      const response = await fetch(DATA_URL, { cache: "no-cache" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const parsed = await response.json();
      return { ...FALLBACK, ...(parsed && typeof parsed === "object" ? parsed : {}) };
    } catch (error) {
      console.warn("Could not load content/brand.json", error);
      return { ...FALLBACK };
    }
  }

  const ready = loadData();

  function origin() {
    return (typeof location !== "undefined" && location.origin) || "";
  }

  function absolute(path) {
    if (!path) return "";
    if (/^https?:\/\//i.test(path)) return path;
    try {
      return new URL(path, origin() || "https://example.test").href;
    } catch {
      return path;
    }
  }

  /* ------------------------------------------------------------- schema.org */
  function socialUrls(brand) {
    return (Array.isArray(brand.socials) ? brand.socials : [])
      .map((item) => item && item.url)
      .filter(Boolean);
  }

  function buildGraph(brand, pageUrl, title) {
    const site = absolute("") || origin();
    const siteUrl = brand.siteUrl ? absolute(brand.siteUrl) : (origin() || site);
    const sameAs = socialUrls(brand).map(absolute);

    const organization = {
      "@type": "Organization",
      "@id": `${siteUrl}#organization`,
      name: brand.brand,
      alternateName: brand.handle ? brand.handle.replace(/^@/, "") : undefined,
      url: siteUrl,
      description: brand.shortDescription || brand.description,
      logo: {
        "@type": "ImageObject",
        url: absolute(brand.logo || brand.photo),
        caption: brand.brand
      },
      image: absolute(brand.photo || brand.logo),
      sameAs: sameAs.length ? sameAs : undefined,
      founder: { "@id": `${siteUrl}#person` }
    };

    const person = {
      "@type": "Person",
      "@id": `${siteUrl}#person`,
      name: brand.name,
      alternateName: [brand.brand, brand.handle].filter(Boolean).join(" ") || undefined,
      givenName: brand.name,
      jobTitle: brand.jobTitle,
      description: brand.description || brand.shortDescription,
      url: siteUrl,
      image: absolute(brand.photo || brand.logo),
      sameAs: sameAs.length ? sameAs : undefined,
      knowsAbout: brand.knowsAbout,
      worksFor: { "@id": `${siteUrl}#organization` },
      founderOf: { "@id": `${siteUrl}#organization` },
      address: brand.location ? {
        "@type": "PostalAddress",
        addressLocality: brand.location.addressLocality,
        addressRegion: brand.location.addressRegion,
        addressCountry: brand.location.addressCountry
      } : undefined
    };

    const website = {
      "@type": "WebSite",
      "@id": `${siteUrl}#website`,
      url: siteUrl,
      name: brand.brand,
      description: brand.shortDescription || brand.description,
      publisher: { "@id": `${siteUrl}#organization` },
      inLanguage: "en-IN"
    };

    const isAbout = /about\.html/i.test(pageUrl);
    const webpage = {
      "@type": isAbout ? "AboutPage" : "WebPage",
      "@id": `${pageUrl}#webpage`,
      url: pageUrl,
      name: title || brand.brand,
      description: brand.shortDescription || brand.description,
      isPartOf: { "@id": `${siteUrl}#website` },
      about: { "@id": `${siteUrl}#person` },
      primaryImageOfPage: absolute(brand.photo || brand.logo) || undefined,
      inLanguage: "en-IN"
    };

    const graph = [organization, person, website, webpage];

    if (isAbout && Array.isArray(brand.faq) && brand.faq.length) {
      graph.push({
        "@type": "FAQPage",
        "@id": `${pageUrl}#faq`,
        isPartOf: { "@id": `${pageUrl}#webpage` },
        mainEntity: brand.faq
          .filter((entry) => entry && entry.question && entry.answer)
          .map((entry) => ({
            "@type": "Question",
            name: entry.question,
            acceptedAnswer: { "@type": "Answer", text: entry.answer }
          }))
      });
    }

    // Drop empty keys so Google never receives null/undefined noise.
    const clean = (value) => JSON.parse(JSON.stringify(value, (key, item) => (
      item === undefined || item === null || item === "" ? undefined : item
    )));

    return { "@context": "https://schema.org", "@graph": clean(graph) };
  }

  function injectSchema(data) {
    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.setAttribute("data-sgu", "brand-schema");
    script.textContent = JSON.stringify(data, null, 2);
    document.head.appendChild(script);
  }

  /* -------------------------------------------------------------- meta tags */
  function setMeta(attribute, key, content) {
    if (!content) return;
    let tag = document.head.querySelector(`meta[${attribute}="${key}"]`);
    if (!tag) {
      tag = document.createElement("meta");
      tag.setAttribute(attribute, key);
      document.head.appendChild(tag);
    }
    tag.setAttribute("content", content);
  }

  function applyMeta(brand, pageUrl) {
    const title = document.title || brand.brand;
    setMeta("name", "description", brand.shortDescription || brand.description);
    setMeta("name", "author", brand.name);
    setMeta("property", "og:site_name", brand.brand);
    setMeta("property", "og:type", /about\.html/i.test(pageUrl) ? "profile" : "website");
    setMeta("property", "og:title", title);
    setMeta("property", "og:description", brand.shortDescription || brand.description);
    setMeta("property", "og:image", absolute(brand.photo || brand.logo));
    setMeta("property", "og:url", pageUrl);
    setMeta("name", "twitter:card", "summary_large_image");
    setMeta("name", "twitter:title", title);
    setMeta("name", "twitter:description", brand.shortDescription || brand.description);
    setMeta("name", "twitter:image", absolute(brand.photo || brand.logo));

    let canonical = document.head.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.setAttribute("rel", "canonical");
      document.head.appendChild(canonical);
    }
    canonical.setAttribute("href", pageUrl);
  }

  /* ------------------------------------------------------------ DOM filling */
  function fillSlots(brand) {
    const slots = document.querySelectorAll("[data-brand]");
    slots.forEach((node) => {
      const key = node.getAttribute("data-brand");
      const value = brand[key];
      if (value === undefined || value === null || value === "") return;
      if (node.tagName === "IMG") {
        node.src = absolute(value);
        if (!node.alt) node.alt = `${brand.name} — ${brand.brand}`;
      } else if (node.tagName === "A") {
        node.href = absolute(value);
      } else {
        node.textContent = value;
      }
    });
  }

  function applyHero(brand) {
    const heroName = document.getElementById("nameText");
    const handle = document.getElementById("handleText");
    const tagline = document.getElementById("taglineText");
    const avatar = document.getElementById("avatarImg");
    const footerName = document.getElementById("footerName");
    if (heroName) heroName.textContent = brand.name || brand.brand;
    if (handle) handle.textContent = brand.handle;
    if (tagline) tagline.textContent = brand.tagline;
    if (avatar && brand.photo) avatar.src = absolute(brand.photo);
    if (footerName) footerName.textContent = brand.brand;
  }

  function socialIcon(platform) {
    const icons = {
      youtube: "▶", instagram: "📸", discord: "💬", tiktok: "♪", x: "𝕏",
      twitter: "𝕏", twitch: "🎮", telegram: "✈", whatsapp: "🟢", facebook: "f"
    };
    return icons[String(platform || "").toLowerCase()] || "🔗";
  }

  function renderSocials(brand) {
    document.querySelectorAll("[data-brand-socials]").forEach((box) => {
      box.textContent = "";
      const items = (brand.socials || []).filter((item) => item && item.platform && item.url);
      if (!items.length) { box.hidden = true; return; }
      items.forEach((item) => {
        const link = document.createElement("a");
        link.className = "about-social";
        link.href = item.url;
        link.target = "_blank";
        link.rel = "noopener me";
        const icon = document.createElement("span");
        icon.className = "about-social-icon";
        icon.textContent = socialIcon(item.platform);
        const name = document.createElement("span");
        name.className = "about-social-name";
        name.textContent = item.platform;
        const handle = document.createElement("span");
        handle.className = "about-social-handle";
        handle.textContent = String(item.url).replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
        link.appendChild(icon);
        link.appendChild(name);
        link.appendChild(handle);
        box.appendChild(link);
      });
    });
  }

  function renderFacts(brand) {
    document.querySelectorAll("[data-brand-facts]").forEach((box) => {
      box.textContent = "";
      (brand.facts || []).filter(Boolean).forEach((fact) => {
        const card = document.createElement("div");
        card.className = "about-fact";
        const label = document.createElement("span");
        label.className = "about-fact-label";
        label.textContent = fact.label;
        const value = document.createElement("span");
        value.className = "about-fact-value";
        value.textContent = fact.value;
        card.appendChild(label);
        card.appendChild(value);
        box.appendChild(card);
      });
    });
  }

  /* "Creator of …" — stays invisible until brand.json has real entries. */
  function renderCreations(brand) {
    const list = (brand.creations || []).filter((item) => item && item.name);
    document.querySelectorAll("[data-brand-creations]").forEach((box) => {
      box.textContent = "";
      box.hidden = list.length === 0;
      list.forEach((item) => {
        const card = document.createElement("article");
        card.className = "about-creation";
        const title = document.createElement("h3");
        title.className = "about-creation-title";
        title.textContent = item.name;
        card.appendChild(title);
        if (item.description) {
          const text = document.createElement("p");
          text.className = "about-creation-text";
          text.textContent = item.description;
          card.appendChild(text);
        }
        if (item.url) {
          const link = document.createElement("a");
          link.className = "about-creation-link";
          link.href = item.url;
          link.target = "_blank";
          link.rel = "noopener";
          link.textContent = "See it ↗";
          card.appendChild(link);
        }
        box.appendChild(card);
      });
    });
  }

  function renderAboutText(brand) {
    const about = brand.about || {};
    document.querySelectorAll("[data-brand-about-paragraphs]").forEach((box) => {
      box.textContent = "";
      (about.paragraphs || []).filter(Boolean).forEach((text) => {
        const paragraph = document.createElement("p");
        paragraph.className = "about-paragraph";
        paragraph.textContent = text;
        box.appendChild(paragraph);
      });
    });
    const heading = document.querySelector("[data-brand-about-heading]");
    if (heading && about.heading) heading.textContent = about.heading;
  }

  function renderFaq(brand) {
    document.querySelectorAll("[data-brand-faq]").forEach((box) => {
      box.textContent = "";
      const entries = (brand.faq || []).filter((item) => item && item.question && item.answer);
      box.hidden = entries.length === 0;
      entries.forEach((entry) => {
        const item = document.createElement("details");
        item.className = "about-faq-item";
        const summary = document.createElement("summary");
        summary.className = "about-faq-question";
        summary.textContent = entry.question;
        const answer = document.createElement("p");
        answer.className = "about-faq-answer";
        answer.textContent = entry.answer;
        item.appendChild(summary);
        item.appendChild(answer);
        box.appendChild(item);
      });
    });
  }

  function renderContact(brand) {
    const contact = brand.contact || {};
    document.querySelectorAll("[data-brand-contact]").forEach((box) => {
      box.textContent = "";
      const lines = [contact.email, contact.business].filter(Boolean);
      box.hidden = lines.length === 0;
      lines.forEach((line) => {
        const paragraph = document.createElement("p");
        paragraph.className = "about-contact-line";
        paragraph.textContent = line;
        box.appendChild(paragraph);
      });
    });
  }

  /* ------------------------------------------------------------------- boot */
  ready.then((brand) => {
    const pageUrl = (typeof location !== "undefined" && location.href) || "";
    fillSlots(brand);
    applyHero(brand);
    applyMeta(brand, pageUrl);
    renderSocials(brand);
    renderFacts(brand);
    renderCreations(brand);
    renderAboutText(brand);
    renderFaq(brand);
    renderContact(brand);
    injectSchema(buildGraph(brand, pageUrl, document.title));
    document.documentElement.setAttribute("data-brand-ready", "true");
  });

  return {
    ready,
    buildGraph,
    absolute,
    socialUrls
  };
})();
