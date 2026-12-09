const glyphs: Readonly<Record<string, string>> = {
  "0": "75557",
  "1": "26227",
  "2": "71747",
  "3": "71717",
  "4": "55711",
  "5": "74717",
  "6": "74757",
  "7": "71122",
  "8": "75757",
  "9": "75717",
};

export function pixelText(value: string, size: number, x = 0, y = 0) {
  return [...value.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase()]
    .map((char, index) =>
      [...(glyphs[char] ?? "71202")]
        .map((row, dy) => {
          let path = "";
          for (let dx = 0; dx < 3; dx++) {
            if (Number(row) & (4 >> dx)) {
              path += `M${x + (index * 4 + dx) * size} ${y + dy * size}h${size}v${size}h-${size}z`;
            }
          }
          return path;
        })
        .join(""),
    )
    .join("");
}

export const masterPixels = "M-4-6h2v-2h4v2h2v2h2v8h-2v3h-8V4h-2v-8h2z";
export const childPixels = "M-2-4h4v2h2v3H2v3h-4V1h-2v-3h2z";
