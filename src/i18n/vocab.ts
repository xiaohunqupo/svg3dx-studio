/**
 * Official svg3dx vocabulary (draft 0.2).
 * XML / file values stay English identifiers; UI shows locale labels.
 * Keep in sync with docs/svg3dx-vocab-draft-0.2.md.
 */

export type LocalePair = { zh: string; en: string };

/** Built-in material keywords (§8.5) — value saved is the English key. */
export const MATERIAL_LABELS = {
  default: { zh: "默认", en: "Default" },
  steel: { zh: "钢", en: "Steel" },
  stainless: { zh: "不锈钢", en: "Stainless" },
  aluminum: { zh: "铝", en: "Aluminum" },
  copper: { zh: "铜", en: "Copper" },
  brass: { zh: "黄铜", en: "Brass" },
  plastic: { zh: "塑料", en: "Plastic" },
  rubber: { zh: "橡胶", en: "Rubber" },
  concrete: { zh: "混凝土", en: "Concrete" },
  glass: { zh: "玻璃", en: "Glass" },
  wood: { zh: "木材", en: "Wood" },
} as const satisfies Record<string, LocalePair>;

export type MaterialKey = keyof typeof MATERIAL_LABELS;

/** Element / type official names (§3.2 / §8). */
export const ELEMENT_LABELS = {
  line: { zh: "直线", en: "Line" },
  arc: { zh: "圆弧", en: "Arc" },
  path: { zh: "路径", en: "Path" },
  box: { zh: "长方体", en: "Box" },
  cylinder: { zh: "圆柱", en: "Cylinder" },
  sphere: { zh: "球体", en: "Sphere" },
  cone: { zh: "圆锥", en: "Cone" },
  torus: { zh: "圆环", en: "Torus" },
  wedge: { zh: "楔体", en: "Wedge" },
  prism: { zh: "棱柱", en: "Prism" },
  "sector-cylinder": { zh: "扇形柱", en: "Sector Cylinder" },
  pyramid: { zh: "棱锥", en: "Pyramid" },
  extrude: { zh: "拉伸体", en: "Extrude" },
  revolve: { zh: "旋转体", en: "Revolve" },
  loft: { zh: "放样体", en: "Loft" },
  sweep: { zh: "扫掠体", en: "Sweep" },
  pipe: { zh: "圆管", en: "Pipe" },
  gltf: { zh: "glTF 引用", en: "glTF" },
  svg3dx: { zh: "嵌套配方", en: "Nested svg3dx" },
  section: { zh: "截面", en: "Section" },
  text: { zh: "文字", en: "Text" },
  label: { zh: "标签", en: "Label" },
  dimension: { zh: "尺寸", en: "Dimension" },
  fonts: { zh: "字体集", en: "Fonts" },
  font: { zh: "字体", en: "Font" },
  "bool-union": { zh: "并集", en: "Union" },
  "bool-subtract": { zh: "差集", en: "Subtract" },
  "bool-intersect": { zh: "交集", en: "Intersect" },
  if: { zh: "如果", en: "If" },
  "if-not": { zh: "如果非", en: "If not" },
  "loop-points": { zh: "点列循环", en: "Loop points" },
  "loop-range": { zh: "范围循环", en: "Loop range" },
  use: { zh: "引用", en: "Use" },
  model: { zh: "模型", en: "Model" },
  material: { zh: "材质", en: "Material" },
  materials: { zh: "材质集", en: "Materials" },
  texture: { zh: "贴图", en: "Texture" },
  textures: { zh: "贴图集", en: "Textures" },
  animate: { zh: "动画", en: "Animate" },
  animateTransform: { zh: "变换动画", en: "Animate transform" },
  group: { zh: "组", en: "Group" },
} as const satisfies Record<string, LocalePair>;

export type ElementKey = keyof typeof ELEMENT_LABELS;

/**
 * Standard attribute official names.
 * Keys are XML attribute local names (or `s3dx:transform` / transform parts).
 */
export const ATTR_LABELS = {
  // common / identity
  id: { zh: "标识", en: "id" },
  class: { zh: "分类", en: "class" },
  type: { zh: "类型", en: "type" },
  href: { zh: "引用", en: "href" },
  clip: { zh: "片段", en: "clip" },
  mode: { zh: "模式", en: "mode" },
  form: { zh: "形式", en: "form" },
  test: { zh: "条件", en: "test" },
  active: { zh: "激活", en: "active" },

  // appearance §8
  fill: { zh: "填充", en: "fill" },
  material: { zh: "材质", en: "material" },
  opacity: { zh: "不透明度", en: "opacity" },
  color: { zh: "颜色", en: "color" },
  metalness: { zh: "金属度", en: "metalness" },
  roughness: { zh: "粗糙度", en: "roughness" },
  emissive: { zh: "自发光", en: "emissive" },
  emissiveIntensity: { zh: "自发光强度", en: "emissiveIntensity" },
  ior: { zh: "折射率", en: "ior" },
  transmission: { zh: "透射", en: "transmission" },
  thickness: { zh: "厚度", en: "thickness" },
  clearcoat: { zh: "清漆", en: "clearcoat" },
  clearcoatRoughness: { zh: "清漆粗糙度", en: "clearcoatRoughness" },
  occlusion: { zh: "遮蔽", en: "occlusion" },
  normalScale: { zh: "法线强度", en: "normalScale" },
  colorMap: { zh: "颜色贴图", en: "colorMap" },
  metalnessMap: { zh: "金属度贴图", en: "metalnessMap" },
  roughnessMap: { zh: "粗糙度贴图", en: "roughnessMap" },
  emissiveMap: { zh: "自发光贴图", en: "emissiveMap" },
  normalMap: { zh: "法线贴图", en: "normalMap" },
  occlusionMap: { zh: "遮蔽贴图", en: "occlusionMap" },
  ormMap: { zh: "ORM贴图", en: "ormMap" },

  // texture §8.6
  fn: { zh: "函数", en: "fn" },
  resolution: { zh: "分辨率", en: "resolution" },
  wrap: { zh: "环绕", en: "wrap" },
  offset: { zh: "偏移", en: "offset" },
  rotation: { zh: "旋转", en: "rotation" },
  colorSpace: { zh: "颜色空间", en: "colorSpace" },
  octaves: { zh: "倍频", en: "octaves" },
  persistence: { zh: "持续度", en: "persistence" },
  lacunarity: { zh: "间隙度", en: "lacunarity" },
  seed: { zh: "种子", en: "seed" },
  contrast: { zh: "对比度", en: "contrast" },
  colorA: { zh: "颜色A", en: "colorA" },
  colorB: { zh: "颜色B", en: "colorB" },
  axis: { zh: "轴向", en: "axis" },
  duty: { zh: "占空比", en: "duty" },
  ease: { zh: "缓动", en: "ease" },
  source: { zh: "高度源", en: "source" },
  strength: { zh: "强度", en: "strength" },

  // transform
  "s3dx:transform": { zh: "变换", en: "transform" },
  transform: { zh: "变换", en: "transform" },
  xdir: { zh: "X 轴方向", en: "xdir" },
  ydir: { zh: "Y 轴方向", en: "ydir" },
  zdir: { zh: "Z 轴方向", en: "zdir" },
  /** Inspector expand part — SVG/CSS translate / spec tx ty tz. */
  translation: { zh: "平移", en: "translation" },
  /** TRS expand channels (s3dx:transform TRS form). */
  translate: { zh: "平移", en: "translate" },
  rotate: { zh: "旋转 (°)", en: "rotate (°)" },
  scale: { zh: "缩放", en: "scale" },

  // geometry
  "font-size": { zh: "字号", en: "font-size" },
  "font-family": { zh: "字体族", en: "font-family" },
  "text-anchor": { zh: "文字锚点", en: "text-anchor" },
  "dominant-baseline": { zh: "主基线", en: "dominant-baseline" },
  family: { zh: "字体族", en: "family" },
  length: { zh: "长度", en: "length" },
  width: { zh: "宽度", en: "width" },
  height: { zh: "高度", en: "height" },
  diameter: { zh: "直径", en: "diameter" },
  radius: { zh: "半径", en: "radius" },
  sides: { zh: "棱数", en: "sides" },
  bottomDiameter: { zh: "底面直径", en: "bottomDiameter" },
  topDiameter: { zh: "顶面直径", en: "topDiameter" },
  diameter1: { zh: "主直径", en: "diameter1" },
  diameter2: { zh: "圆管直径", en: "diameter2" },
  angle: { zh: "角度", en: "angle" },
  topLength: { zh: "顶边长度", en: "topLength" },
  topWidth: { zh: "顶边宽度", en: "topWidth" },
  points: { zh: "点列", en: "points" },
  center: { zh: "圆心", en: "center" },
  from: { zh: "起点", en: "from" },
  to: { zh: "终点", en: "to" },
  major: { zh: "优弧", en: "major" },
  tag: { zh: "徽章", en: "tag" },
  via: { zh: "折点", en: "via" },
  terminator: { zh: "端符", en: "terminator" },
  spherical: { zh: "球面", en: "spherical" },
  precision: { zh: "小数位", en: "precision" },
  unit: { zh: "单位", en: "unit" },
  "text-plane": { zh: "文字平面", en: "text-plane" },
  mid: { zh: "弧上点", en: "mid" },
  startAngle: { zh: "起始角", en: "startAngle" },
  role: { zh: "角色", en: "role" },
  dir: { zh: "方向", en: "dir" },
  solid: { zh: "实体", en: "solid" },
  blend: { zh: "趋近律", en: "blend" },
  refDir: { zh: "参考方向", en: "refDir" },
  outerCorner: { zh: "外角", en: "outerCorner" },
  innerCorner: { zh: "内角", en: "innerCorner" },
  outerCornerRadius: { zh: "外角半径", en: "outerCornerRadius" },
  innerCornerRadius: { zh: "内角半径", en: "innerCornerRadius" },
  miterLimit: { zh: "斜接极限", en: "miterLimit" },
  path: { zh: "路径", en: "path" },
  innerRadius: { zh: "内半径", en: "innerRadius" },
  start: { zh: "起点值", en: "start" },
  end: { zh: "终点值", en: "end" },
  step: { zh: "步长", en: "step" },

  // animation §10
  attributeName: { zh: "参数", en: "attributeName" },
  dur: { zh: "时长", en: "dur" },
  repeat: { zh: "重复", en: "repeat" },
  begin: { zh: "开始时间", en: "begin" },
  calcMode: { zh: "计算模式", en: "calcMode" },
  /**
   * Animation-element overrides — shared `from`/`to` stay 起点/终点 for curves;
   * `fill` on anim is freeze|remove (not appearance fill).
   */
  animFrom: { zh: "起始值", en: "From" },
  animTo: { zh: "终止值", en: "To" },
  animFill: { zh: "结束后", en: "After end" },
} as const satisfies Record<string, LocalePair>;

export type AttrKey = keyof typeof ATTR_LABELS;

/** `outerCorner` / `innerCorner` enum values (§3.2 sweep / pipe; SVG linejoin). */
export const CORNER_VALUE_LABELS = {
  round: { zh: "圆角", en: "Round" },
  bevel: { zh: "斜切", en: "Bevel" },
  miter: { zh: "斜接", en: "Miter" },
} as const satisfies Record<string, LocalePair>;

export type CornerValueKey = keyof typeof CORNER_VALUE_LABELS;

/**
 * Shared `form` enum values (§3.2).
 * Not every primitive uses every value — see `primitiveForms.ts`.
 */
export const FORM_VALUE_LABELS = {
  angles: { zh: "角参数", en: "Angles" },
  /** Line `form` — local origin → +X by `length` (not the attr label 长度/length). */
  length: { zh: "定长", en: "Fixed length" },
  ends: { zh: "起终点", en: "Endpoints" },
  three: { zh: "三点", en: "Three-point" },
  polyline: { zh: "折线", en: "Polyline" },
  segments: { zh: "曲线段", en: "Segments" },
  /** Pipe trajectory shorthand only (`sweep` is always child path). */
  inline: { zh: "内联", en: "Inline" },
  child: { zh: "子路径", en: "Child path" },
  linear: { zh: "线性", en: "Linear" },
  diameter: { zh: "直径", en: "Diameter" },
  radius: { zh: "半径", en: "Radius" },
  angle: { zh: "角度", en: "Angle" },
  arc: { zh: "弧长", en: "Arc length" },
} as const satisfies Record<string, LocalePair>;

export type FormValueKey = keyof typeof FORM_VALUE_LABELS;

export const TERMINATOR_VALUE_LABELS = {
  arrow: { zh: "箭头", en: "Arrow" },
  dot: { zh: "圆点", en: "Dot" },
  none: { zh: "无", en: "None" },
} as const satisfies Record<string, LocalePair>;

export type TerminatorValueKey = keyof typeof TERMINATOR_VALUE_LABELS;

/** `dimension` `text-plane` values: caption in the dimension-line plane or on local XY. */
export const TEXT_PLANE_VALUE_LABELS = {
  line: { zh: "尺寸线平面", en: "Line plane" },
  local: { zh: "局部 XY", en: "Local XY" },
} as const satisfies Record<string, LocalePair>;

export type TextPlaneValueKey = keyof typeof TEXT_PLANE_VALUE_LABELS;

/** `blend` / animation `calcMode` enum values (§3.2 loft approach law / §10). */
export const BLEND_VALUE_LABELS = {
  linear: { zh: "线性", en: "Linear" },
  sine: { zh: "正弦", en: "Sine" },
  cosine: { zh: "余弦", en: "Cosine" },
  tan: { zh: "正切", en: "Tan" },
  cotan: { zh: "余切", en: "Cotan" },
} as const satisfies Record<string, LocalePair>;

export type BlendValueKey = keyof typeof BLEND_VALUE_LABELS;

/** Animation `ease` direction (§10.1) — not texture `ease`. */
export const ANIM_EASE_VALUE_LABELS = {
  in: { zh: "缓入", en: "In" },
  out: { zh: "缓出", en: "Out" },
  inOut: { zh: "缓入缓出", en: "In-Out" },
} as const satisfies Record<string, LocalePair>;

export type AnimEaseValueKey = keyof typeof ANIM_EASE_VALUE_LABELS;

/** Animation-element `fill` values (§10.1) — not drawable fill. */
export const ANIM_FILL_VALUE_LABELS = {
  remove: { zh: "恢复", en: "Remove" },
  freeze: { zh: "保持", en: "Freeze" },
} as const satisfies Record<string, LocalePair>;

export type AnimFillValueKey = keyof typeof ANIM_FILL_VALUE_LABELS;

/** Texture `fn` values (§8.6). */
export const TEXTURE_FN_VALUE_LABELS = {
  noise: { zh: "噪声", en: "Noise" },
  checker: { zh: "棋盘", en: "Checker" },
  stripes: { zh: "条纹", en: "Stripes" },
  gradient: { zh: "渐变", en: "Gradient" },
  dots: { zh: "圆点", en: "Dots" },
  "normal-from-height": { zh: "高度转法线", en: "Normal from height" },
  constant: { zh: "常量", en: "Constant" },
  image: { zh: "外部图像", en: "Image" },
} as const satisfies Record<string, LocalePair>;

export type TextureFnValueKey = keyof typeof TEXTURE_FN_VALUE_LABELS;

/** `text-anchor` values. */
export const TEXT_ANCHOR_VALUE_LABELS = {
  start: { zh: "起点", en: "Start" },
  middle: { zh: "中点", en: "Middle" },
  end: { zh: "终点", en: "End" },
} as const satisfies Record<string, LocalePair>;

export type TextAnchorValueKey = keyof typeof TEXT_ANCHOR_VALUE_LABELS;

export const TEXT_ANCHOR_VALUES = Object.keys(
  TEXT_ANCHOR_VALUE_LABELS
) as TextAnchorValueKey[];

export const DOMINANT_BASELINE_VALUE_LABELS = {
  "text-before-edge": { zh: "上沿", en: "Before-edge" },
  hanging: { zh: "悬挂", en: "Hanging" },
  central: { zh: "居中", en: "Central" },
  mathematical: { zh: "数学", en: "Mathematical" },
  middle: { zh: "中线", en: "Middle" },
  alphabetic: { zh: "字母", en: "Alphabetic" },
  ideographic: { zh: "表意", en: "Ideographic" },
  "text-after-edge": { zh: "下沿", en: "After-edge" },
} as const satisfies Record<string, LocalePair>;

export type DominantBaselineValueKey = keyof typeof DOMINANT_BASELINE_VALUE_LABELS;

/** `dominant-baseline` alignment points, top to bottom on the default face. */
export const DOMINANT_BASELINE_VALUES = Object.keys(
  DOMINANT_BASELINE_VALUE_LABELS
) as DominantBaselineValueKey[];

/** Dropdown value for an authored baseline. `auto` displays as alphabetic. */
export function dominantBaselineSelectValue(
  raw: string | undefined
): string | undefined {
  const value = (raw ?? "").trim();
  if (!value) return undefined;
  if (value === "auto") return "alphabetic";
  return value;
}

/** Texture `wrap` values (§8.6). */
export const TEXTURE_WRAP_VALUE_LABELS = {
  repeat: { zh: "重复", en: "Repeat" },
  clamp: { zh: "钳制", en: "Clamp" },
  mirror: { zh: "镜像", en: "Mirror" },
} as const satisfies Record<string, LocalePair>;

export type TextureWrapValueKey = keyof typeof TEXTURE_WRAP_VALUE_LABELS;

/** Texture `colorSpace` values (§8.6). */
export const TEXTURE_COLOR_SPACE_VALUE_LABELS = {
  srgb: { zh: "sRGB", en: "sRGB" },
  linear: { zh: "线性", en: "Linear" },
} as const satisfies Record<string, LocalePair>;

export type TextureColorSpaceValueKey =
  keyof typeof TEXTURE_COLOR_SPACE_VALUE_LABELS;

/** Texture `axis` values (§8.6). */
export const TEXTURE_AXIS_VALUE_LABELS = {
  u: { zh: "U", en: "U" },
  v: { zh: "V", en: "V" },
} as const satisfies Record<string, LocalePair>;

export type TextureAxisValueKey = keyof typeof TEXTURE_AXIS_VALUE_LABELS;

/** Texture `ease` values (§8.6 gradient). */
export const TEXTURE_EASE_VALUE_LABELS = {
  linear: { zh: "线性", en: "Linear" },
  smooth: { zh: "平滑", en: "Smooth" },
} as const satisfies Record<string, LocalePair>;

export type TextureEaseValueKey = keyof typeof TEXTURE_EASE_VALUE_LABELS;

/** Group `role` values (§4.1). */
export const ROLE_VALUE_LABELS = {
  locator: { zh: "位姿插座", en: "Locator" },
} as const satisfies Record<string, LocalePair>;

export type RoleValueKey = keyof typeof ROLE_VALUE_LABELS;
