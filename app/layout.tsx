import "@fontsource/barlow-condensed/800-italic.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "leaflet/dist/leaflet.css";
import "./globals.css";
import { Analytics } from "@vercel/analytics/next";
import Script from "next/script";
import { siteUrl } from "@/lib/siteUrl";

// Google tag (Google Analytics / Tag Manager container). The ID is public —
// it is printed in the page source by design. Override with
// NEXT_PUBLIC_GTM_ID in the environment if you ever switch containers.
const GTM_ID = process.env.NEXT_PUBLIC_GTM_ID ?? "GTM-TDZFHLG3";
const title = "Dropzone | PUBG Mobile & BGMI Training Hub";
const description =
  "Free PUBG Mobile & BGMI training hub: Map Planner, map analysis and stats, Replay Review and Team Discussion for squads.";
// Link previews (WhatsApp, Discord, X, iMessage...): metadataBase makes the
// share image URL absolute, and the picture itself comes from
// app/opengraph-image.tsx (served at /opengraph-image).
export const metadata = {
  metadataBase: new URL(siteUrl()),
  title,
  description,
  applicationName: "Dropzone",
  openGraph: {
    type: "website",
    siteName: "Dropzone",
    title,
    description,
    url: "/",
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
  },
};
export const viewport = { themeColor: "#0c0d10", colorScheme: "dark" };
// Applies the saved theme (see lib/theme.ts) before the page paints, so a
// light or custom theme never flashes the dark one first.
const themeBoot = `(function(){try{
var d={mode:"dark",custom:{bg:"#131a24",accent:"#ffbd22",text:"#f4f6fa"}},t=d,h=/^#[0-9a-f]{6}$/i;
try{var r=JSON.parse(localStorage.getItem("dropzone-theme")||"null");
if(r&&typeof r==="object"){var c=r.custom||{};
t={mode:r.mode==="light"||r.mode==="custom"?r.mode:"dark",custom:{bg:h.test(c.bg||"")?c.bg:d.custom.bg,accent:h.test(c.accent||"")?c.accent:d.custom.accent,text:h.test(c.text||"")?c.text:d.custom.text}}}}catch(e){}
var el=document.documentElement;el.dataset.theme=t.mode;var bg=t.mode==="light"?"#f2f3f5":"#0c0d10";
if(t.mode==="custom"){
var lum=function(x){var n=parseInt(x.slice(1),16),a=[(n>>16)&255,(n>>8)&255,n&255].map(function(v){v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)});return .2126*a[0]+.7152*a[1]+.0722*a[2]};
el.style.setProperty("--background",t.custom.bg);el.style.setProperty("--primary",t.custom.accent);el.style.setProperty("--foreground",t.custom.text);
el.style.setProperty("--on-primary",lum(t.custom.accent)>.42?"#101216":"#ffffff");
var con=function(x,y){var a=lum(x),b=lum(y);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
var mix=function(x,y,k){var p=parseInt(x.slice(1),16),q=parseInt(y.slice(1),16),o="#";
[16,8,0].forEach(function(s){var v=Math.round(((p>>s)&255)+((((q>>s)&255)-((p>>s)&255))*k));o+=(v<16?"0":"")+v.toString(16)});return o};
var ink=t.custom.accent;
if(con(ink,t.custom.bg)<4.5){var tw=lum(t.custom.bg)>.4?"#000000":"#ffffff",lo=0,hi=1;
for(var i=0;i<14;i++){var m=(lo+hi)/2;if(con(mix(ink,tw,m),t.custom.bg)>=4.5)hi=m;else lo=m}
ink=mix(ink,tw,hi)}
el.style.setProperty("--accent-ink",ink);
el.style.colorScheme=lum(t.custom.bg)>.5?"light":"dark";bg=t.custom.bg}
var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",bg)
}catch(e){}})();`;
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    // data-theme starts as the dark default so the server HTML matches what the
    // boot script below leaves in place. suppressHydrationWarning is needed
    // because that script may switch data-theme / inline CSS variables to the
    // saved light or custom theme before React hydrates.
    <html
      lang="en"
      className="bg-background"
      data-theme="dark"
      suppressHydrationWarning
    >
      <body className="font-sans antialiased">
        {/* Google tag: the <noscript> part goes immediately after <body>,
            the script loads after the page becomes interactive. The CSP in
            next.config.mjs allows googletagmanager.com / google-analytics.com
            so these are not blocked in production. */}
        <noscript>
          <iframe
            src={`https://www.googletagmanager.com/ns.html?id=${GTM_ID}`}
            height="0"
            width="0"
            style={{ display: "none", visibility: "hidden" }}
            title="Google tag"
          />
        </noscript>
        {/* Standard Google Tag Manager install (the container itself holds
            the GA4 "Google tag" for G-C5VTERPYDW, so it must NOT also be
            configured here or every visit would be counted twice).
            `gtag` is only a queue function so lib/analytics.ts can send
            section page views into the same dataLayer. */}
        <Script id="google-tag" strategy="afterInteractive">
          {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});
w.gtag=w.gtag||function(){w[l].push(arguments);};
var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';
j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','${GTM_ID}');`}
        </Script>
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
        {/* Structured data: tells Google the site name is "Dropzone" (so
            search results show it instead of the raw domain). */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@graph": [
                {
                  "@type": "WebSite",
                  name: "Dropzone",
                  alternateName: "Dropzone | PUBG Mobile & BGMI Training Hub",
                  url: `${siteUrl()}/`,
                },
                {
                  "@type": "WebApplication",
                  name: "Dropzone",
                  applicationCategory: "GameApplication",
                  operatingSystem: "Web",
                  url: `${siteUrl()}/`,
                  isAccessibleForFree: true,
                  offers: {
                    "@type": "Offer",
                    price: "0",
                    priceCurrency: "USD",
                  },
                  featureList: [
                    "Map Planner",
                    "Map analysis and stats",
                    "Replay Review",
                    "Team Discussion",
                    "Squad chat",
                  ],
                },
              ],
            }),
          }}
        />
        {children}
        <Analytics />
      </body>
    </html>
  );
}
