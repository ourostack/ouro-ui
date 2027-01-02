import { Picture } from "@/components/ouro/picture/picture";

// expect: A drawing from Ouro
// expect: data-ouro="picture"
export default function PictureSection() {
  return <Picture label="A drawing from Ouro" file="pictures/ouro.png" emoji="🐍" paper="#f4e6d0" />;
}
