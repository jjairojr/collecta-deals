// Lote 168b (G553): og:type de produto. O metadata do Next não aceita "product" no
// openGraph; esta tag sai no corpo e o React 19 a leva para o <head>. A página que usa
// pede productOpenGraph(..., { product: true }), que tira o og:type "website".
export default function ProductOgType() {
  return <meta property="og:type" content="product" />;
}
