import AbsensiApp from "@/components/absensi/AbsensiApp";
import { SITE_URL, SITE_NAME, YAYASAN_NAME } from "@/lib/site";

// JSON-LD structured data for the root page so search engines understand the
// organization and site without executing JavaScript.
const jsonLd = [
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: YAYASAN_NAME,
    url: SITE_URL,
    logo: `${SITE_URL}/logo-almaghfirah.png`,
    sameAs: [SITE_URL],
  },
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: SITE_URL,
    inLanguage: "id",
  },
];

export default function Home() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <AbsensiApp />
    </>
  );
}
