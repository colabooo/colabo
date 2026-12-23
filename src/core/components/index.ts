// Components: named, reusable groups of elements. Built-ins are data here; the user's library lives in the app data
// folder (src/editor/library.ts) and is registered in library.ts once read. Inserted copies are ordinary groups.
export { family, SQUEEZE_MAX, QUALIFIER_LEAD, roleStyle, setRole, textLines, isFigure, inkOf, evenFamilies, koreanType, splitUnit, unitRuns, withText, fitSlot, mapColors, scaleType, type Role, type Squeeze } from "./type";
export { tightTable, growTable, litRowOf, litTable, rowWords, litRowNow, rowStyle, unlitRow } from "./tableLook";
export { barsEnd, chartData, chartDefaults, chartLook } from "./chartLook";
export { FILL_SHARE, rhythmTop, BODY_END, VARIANTS, arrangementOf, ownTitle, takesTitle, TITLED, designOf, slotsOf, imageSlotsOf, reachOf, isUserComponentId, type Component } from "./parts";
export { scrimStops, SCRIM_BEND, SPREAD_MAX, scrimFor, scrimOf, busyShare, calmAdvice, calmCrop, anchorCrop, cropNote, type WordColours } from "./photo";
export { BULLET_LH_MAX } from "./layouts";
export { BUILTIN_COMPONENTS, BUILTIN_IDS } from "./builtins";
export { drawnData, unorphan, orphaned } from "./plain";
export { LAYOUT_IDS, userComponents, putUserComponent, dropUserComponent, getComponent, componentIds, reserveComponentId, takenComponentIds, componentAssets, listComponents } from "./library";
export { layoutIdOf, isLead, roleFamily, longClaim, familyOf, roleSizes, sizeRemedy, mainRoleSize } from "./roles";
export { rescrim, fullBleed, inBand, FILLABLE, bulleted, finishInsert, clearOfImages } from "./finish";
export { componentName, NAME_RULE, componentId, snapshot, encodeComponent, decodeComponent } from "./userFile";
