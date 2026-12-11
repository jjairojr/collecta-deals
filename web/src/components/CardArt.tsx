import { useEffect, useState } from "react";
import { ImageOff } from "lucide-react";
import { cardImageURL, tcgProductImageURL } from "../api";

export default function CardArt({
  set,
  number,
  name,
  productID,
  imageURL,
  game,
  onMissing,
  className = "",
}: {
  set: string;
  number: string;
  name?: string;
  productID?: number;
  imageURL?: string;
  game?: string;
  // Diz se nenhuma imagem abriu.
  onMissing?: (missing: boolean) => void;
  className?: string;
}) {
  const sources: string[] = [];
  if (imageURL) {
    sources.push(imageURL);
  }
  if (set) {
    sources.push(cardImageURL(set, number, productID, game));
  }
  if (productID) {
    sources.push(tcgProductImageURL(productID));
  }
  const [sourceIdx, setSourceIdx] = useState(0);
  // Reset to the first source whenever the inputs change (e.g. the seller edits
  // the image URL live), so a prior onError fallthrough doesn't stick.
  useEffect(() => {
    setSourceIdx(0);
  }, [imageURL, productID, set, number, game]);
  const missing = sourceIdx >= sources.length;
  useEffect(() => {
    onMissing?.(missing);
  }, [missing, onMissing]);
  if (missing) {
    return (
      <div
        className={`relative flex flex-col items-center justify-center overflow-hidden bg-panel text-center ${className}`}
      >
        <div aria-hidden className="art-stripes-45 pointer-events-none absolute inset-0 opacity-70" />
        <ImageOff aria-hidden className="relative h-auto w-1/3 max-w-[34px] text-brand-label/60" />
        <span className="relative mt-1 max-w-full truncate px-1 font-mono text-[10px] leading-tight text-slate-400">
          {number}
        </span>
      </div>
    );
  }
  return (
    <img
      src={sources[sourceIdx]}
      alt={name ?? number}
      loading="lazy"
      onError={() => setSourceIdx((i) => i + 1)}
      className={`bg-panel object-cover ${className}`}
    />
  );
}
