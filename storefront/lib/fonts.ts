import localFont from "next/font/local";

// The font files live in the repository (app/fonts, Google Fonts latin subset, OFL).
// Downloading them in the build fails now and then: Google sometimes answers with an
// address without the file extension, which next/font/google cannot read.
// Baloo 2 and DM Sans are variable files: one file serves the listed weights.
const baloo = localFont({
  src: [
    { path: "../app/fonts/baloo-2-latin.woff2", weight: "600" },
    { path: "../app/fonts/baloo-2-latin.woff2", weight: "700" },
    { path: "../app/fonts/baloo-2-latin.woff2", weight: "800" },
  ],
  variable: "--font-baloo",
});
const dmSans = localFont({
  src: [
    { path: "../app/fonts/dm-sans-latin.woff2", weight: "400" },
    { path: "../app/fonts/dm-sans-latin.woff2", weight: "500" },
    { path: "../app/fonts/dm-sans-latin.woff2", weight: "700" },
  ],
  variable: "--font-dm-sans",
});
const pressStart = localFont({
  src: "../app/fonts/press-start-2p-latin.woff2",
  weight: "400",
  variable: "--font-press-start",
});

/** As três fontes do site, para a classe do <html>: no layout e na tela de erro geral. */
export const fontVariables = `${baloo.variable} ${dmSans.variable} ${pressStart.variable}`;

/** As mesmas fontes em CSS, para pages/, onde a classe não pode ir no <html>. */
export const fontRootCSS = `:root{--font-baloo:${baloo.style.fontFamily};--font-dm-sans:${dmSans.style.fontFamily};--font-press-start:${pressStart.style.fontFamily}}`;
