import type { LocationTag } from "../models/Location.js";

type LocationInfo = {
  city: string;
  state: string;
  tags: LocationTag[];
};

export const determineB2CZone = (origin: LocationInfo, destination: LocationInfo): string => {
  const hasTag = (loc: LocationInfo, tag: LocationTag) =>
    loc.tags?.map((t) => t.toLowerCase()).includes(tag.toLowerCase());

  // 1. Special Zone (highest priority)
  if (hasTag(origin, "special_zone") || hasTag(destination, "special_zone")) {
    return "SPECIAL_ZONE";
  }

  // 2. Within City
  if (origin.city?.toLowerCase() === destination.city?.toLowerCase()) {
    return "WITHIN_CITY";
  }

  // 3. Within Region
  const regions: LocationTag[] = ["north", "south", "east", "west"];
  for (const r of regions) {
    if (hasTag(origin, r) && hasTag(destination, r)) {
      return "WITHIN_REGION";
    }
  }

  // 4. Metro to Metro
  if (hasTag(origin, "metro") && hasTag(destination, "metro")) {
    return "METRO_TO_METRO";
  }

  // 5. ROI (fallback)
  return "ROI";
};
