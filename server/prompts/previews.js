// Prompts for the four-view preview sheet. All four views are drawn in ONE image so they show
// exactly the same object; the browser splits the sheet into four images for Meshy.
export const SHEET_LAYOUT = ["front", "left", "back", "right"]; // top-left, top-right, bottom-left, bottom-right

export function sheetPrompt(description) {
  return `Product design turnaround sheet for a 3D-printable figure.
A 2x2 grid of four equal square panels on a plain pure white background, showing the SAME single object at the same scale, size and height in every panel:
- top-left panel: FRONT view, facing the viewer
- top-right panel: LEFT SIDE view, the object turned 90 degrees
- bottom-left panel: BACK view, turned 180 degrees
- bottom-right panel: RIGHT SIDE view, turned 270 degrees
Each view is centered in its panel with a margin around it, the whole object visible, orthographic camera at the object's mid-height, soft even studio lighting, no cast shadows, no text, no labels, no borders or grid lines, no other objects.
The object: ${description}
It must be one solid piece standing on a flat base, with chunky sturdy proportions and no thin fragile parts, so it can be 3D printed.`;
}

export function revisePrompt(change, description) {
  return `This is a 2x2 turnaround sheet of one object (front, left side, back, right side). Keep exactly the same layout, panel positions, camera angles, scale, white background and style, and keep everything else about the object the same.
Change only this, consistently in all four views: ${change}
Full description of the updated object: ${description}`;
}
