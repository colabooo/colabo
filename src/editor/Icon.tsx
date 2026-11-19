const paths = {
  select: "m5 3 12 9-6 1-3 6Z",
  text: "M4 5V3h12v2M10 3v14M7 17h6",
  rectangle: "M3 4h14v12H3Z",
  ellipse: "M17 10a7 6 0 1 1-14 0 7 6 0 1 1 14 0",
  line: "m4 16 12-12",
  image: "M3 3h14v14H3ZM3 13l4-4 4 4 3-3 3 3M13 6h.01",
  table: "M3 3h14v14H3ZM3 8h14M3 12h14M8 3v14M12 3v14",
  single: "M3 4h14v12H3Z",
  grid: "M3 3h5v5H3ZM12 3h5v5h-5ZM3 12h5v5H3ZM12 12h5v5h-5Z",
  plus: "M10 4v12M4 10h12",
  minus: "M4 10h12",
  chart: "M3 17h14M5 14v-4M10 14V5M15 14V8",
  fit: "M7 3H3v4M13 3h4v4M3 13v4h4M17 13v4h-4",
  play: "m6 3 10 7-10 7Z",
  pause: "M7 4v12M13 4v12",
  menu: "M3 5h14M3 10h14M3 15h14",
  chevron: "m6 8 4 4 4-4",
  stop: "M5 5h10v10H5Z",
  opacity: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0",
  triangle: "M10 3 17 16H3Z",
  roundRect: "M6 4h8a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3",
  group: "M3 5h5l2 2h7v9H3Z",
  follow: "M2 10s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6ZM12.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0",
  lock: "M5 9h10v8H5ZM7 9V6a3 3 0 0 1 6 0v3",
  unlock: "M5 9h10v8H5ZM7 9V6a3 3 0 0 1 6 0",
  component: "m10 2 3 3-3 3-3-3ZM5 7l3 3-3 3-3-3ZM15 7l3 3-3 3-3-3ZM10 12l3 3-3 3-3-3Z",
  rename: "M4 16h3l9-9-3-3-9 9ZM11 6l3 3",
  trash: "M4 6h12M8 6V4h4v2M6 6l1 11h6l1-11",
  search: "M14 9a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12.6 12.6 16 16",
  folder: "M3 5h5l2 2h7v9H3Z",
} as const;
export type IconName = keyof typeof paths;
// Solid parts drawn over the outline (opacity: the circle's right half).
const fills: Partial<Record<IconName, string>> = { opacity: "M10 3a7 7 0 0 1 0 14Z" };
export function Icon({ name }: { name: IconName }) {
  return <svg className="icon" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={paths[name]} />{fills[name] && <path d={fills[name]} fill="currentColor" stroke="none" />}</svg>;
}
