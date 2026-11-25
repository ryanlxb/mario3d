// 角色渲染共用常量：与 three 无关的纯数据。
//
// 单独成文件是为了让视图层（src/render/trail-view.js）能在 Node 里被单测
// 直接导入 —— character.js 依赖 GLTFLoader（bare 'three' 说明符），在 Node
// 下无法解析；这里只放数值，两侧都能引用，避免调色板/尺寸出现第二份拷贝。

// 模型原点在脚底，快照给的是角色中心。
export const PLAYER_HALF_HEIGHT = 0.8;

// Palette from docs/design/art-direction.md §4.1 (PLAYER_*).
export const PLAYER_COLORS = {
  primary: 0xd24a33,
  anchor: 0x2e4a6b,
  accent: 0xf5e6c8,
};
