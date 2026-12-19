export const initials = (value: string) => value.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
export const humanize = (value: string) => value.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());
export const dateTime = (value: string) => new Date(value).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
export const count = (value: number) => value.toLocaleString("en-IN");
export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;
