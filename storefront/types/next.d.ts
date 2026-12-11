/// <reference types="next" />
/// <reference types="next/image-types/global" />

// Entra no lugar de next-env.d.ts, que o Next escreve sozinho e que fica fora no
// tsconfig. Por causa de pages/500.tsx ele passa a dizer que usePathname e
// useSearchParams podem ser null, o que só acontece dentro de pages/. Esses hooks só
// são usados em app/; não use em pages/.
