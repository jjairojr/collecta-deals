import { getImageProps } from "next/image";
import { isItemPhoto } from "@/components/ui/ArtPlaceholder";

// A foto original da loja pesa; inteira na tela do celular, 1080px bastam.
export function fullPhoto(url: string): string {
  return isItemPhoto(url) ? getImageProps({ src: url, alt: "", width: 1080, height: 1512 }).props.src : url;
}
