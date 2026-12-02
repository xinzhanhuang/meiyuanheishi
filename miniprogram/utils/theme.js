/**
 * miniprogram/utils/theme.js
 * 集美Hi市 2.0 主题颜色系统核心服务 (Theme Service)
 * 恪守 KISS 原则与现代 CSS 变量驱动架构，支持 TabBar/原生导航栏动态联动与跨页面即时广播。
 */

// 预设主题池 (Preset Themes) - 原生导航栏背景色直接与主题主色呼应，覆盖朵朵全部30款精美主题
const PRESET_THEMES = [
  {
    id: 'meiyuan_blue',
    name: '梅院蓝',
    desc: '经典校园蓝，沉稳典雅',
    primary: '#384f8f',
    primaryLight: '#eef2fa',
    primaryHover: '#2e4178',
    tabSelected: '#384f8f',
    navBg: '#384f8f',
    navText: 'white'
  },
  {
    id: 'duoduo_pink',
    name: '初恋粉',
    desc: '朵朵同款粉，温柔元气',
    primary: '#ec7a77',
    primaryLight: '#fdf2f2',
    primaryHover: '#e36c68',
    tabSelected: '#ec7a77',
    navBg: '#ec7a77',
    navText: 'white'
  },
  {
    id: 'sunset_orange',
    name: '活力橙',
    desc: '温暖晚霞橙，明亮热烈',
    primary: '#f3764c',
    primaryLight: '#fff7ed',
    primaryHover: '#de643c',
    tabSelected: '#f3764c',
    navBg: '#f3764c',
    navText: 'white'
  },
  {
    id: 'mint_green',
    name: '薄荷绿',
    desc: '清新初夏绿，自然舒适',
    primary: '#01a968',
    primaryLight: '#ecfdf5',
    primaryHover: '#02985d',
    tabSelected: '#01a968',
    navBg: '#01a968',
    navText: 'white'
  },
  {
    id: 'dark_gold',
    name: '暗金黑',
    desc: '高级质感黑，内敛深邃',
    primary: '#30363e',
    primaryLight: '#f1f5f9',
    primaryHover: '#292e36',
    tabSelected: '#30363e',
    navBg: '#30363e',
    navText: 'white'
  },
  {
    id: 'theme_yellow',
    name: '左牵黄',
    desc: '暖阳明媚黄，充满朝气',
    primary: '#ebab52',
    primaryLight: '#fef9ee',
    primaryHover: '#e59e3d',
    tabSelected: '#ebab52',
    navBg: '#ebab52',
    navText: 'white'
  },
  {
    id: 'theme_cyan',
    name: '云天青',
    desc: '雨过天晴云破处，清透纯粹',
    primary: '#41b8b3',
    primaryLight: '#edf9f9',
    primaryHover: '#39aaa5',
    tabSelected: '#41b8b3',
    navBg: '#41b8b3',
    navText: 'white'
  },
  {
    id: 'theme_navy',
    name: '我太蓝',
    desc: '静谧深邃蓝，从容内敛',
    primary: '#006ba9',
    primaryLight: '#eef6fc',
    primaryHover: '#036096',
    tabSelected: '#006ba9',
    navBg: '#006ba9',
    navText: 'white'
  },
  {
    id: 'theme_purple',
    name: '韵味紫',
    desc: '优雅丁香紫，沉静温和',
    primary: '#564d5e',
    primaryLight: '#f3f1f5',
    primaryHover: '#4b4352',
    tabSelected: '#564d5e',
    navBg: '#564d5e',
    navText: 'white'
  },
  {
    id: 'theme_icecream',
    name: '清凉一夏',
    desc: '海盐冰淇淋，沁人心脾',
    primary: '#5eb7e8',
    primaryLight: '#f1f8fd',
    primaryHover: '#51a4d4',
    tabSelected: '#5eb7e8',
    navBg: '#5eb7e8',
    navText: 'white'
  },
  {
    id: 'theme_seaside',
    name: '阳光海浪',
    desc: '夏日碧浪，阳光爽朗',
    primary: '#099cdd',
    primaryLight: '#eef8fd',
    primaryHover: '#0686c0',
    tabSelected: '#099cdd',
    navBg: '#099cdd',
    navText: 'white'
  },
  {
    id: 'theme_halloween',
    name: '万圣节',
    desc: '神秘午夜紫，奇幻浪漫',
    primary: '#430056',
    primaryLight: '#f7edfa',
    primaryHover: '#3b014c',
    tabSelected: '#430056',
    navBg: '#430056',
    navText: 'white'
  },
  {
    id: 'theme_zoo',
    name: '动物园',
    desc: '生机勃勃橘，野趣盎然',
    primary: '#ff8f27',
    primaryLight: '#fff6ed',
    primaryHover: '#ed7f1a',
    tabSelected: '#ff8f27',
    navBg: '#ff8f27',
    navText: 'white'
  },
  {
    id: 'theme_vending',
    name: '贩卖机',
    desc: '霓虹梦幻紫，潮流个性',
    primary: '#7557cb',
    primaryLight: '#f4f1fb',
    primaryHover: '#6749bd',
    tabSelected: '#7557cb',
    navBg: '#7557cb',
    navText: 'white'
  },
  {
    id: 'theme_green_field',
    name: '绿茵场',
    desc: '青草如茵，奔跑自由',
    primary: '#46922b',
    primaryLight: '#f0f8ed',
    primaryHover: '#3b8123',
    tabSelected: '#46922b',
    navBg: '#46922b',
    navText: 'white'
  },
  {
    id: 'theme_nut',
    name: '坚果',
    desc: '温暖焦糖棕，秋日沉静',
    primary: '#b9522a',
    primaryLight: '#faefe9',
    primaryHover: '#a3451f',
    tabSelected: '#b9522a',
    navBg: '#b9522a',
    navText: 'white'
  },
  {
    id: 'theme_animal',
    name: '动物乐园',
    desc: '萌动元气粉，烂漫童真',
    primary: '#ea6868',
    primaryLight: '#fdf2f2',
    primaryHover: '#d65757',
    tabSelected: '#ea6868',
    navBg: '#ea6868',
    navText: 'white'
  },
  {
    id: 'theme_pixel',
    name: '像素游戏',
    desc: '复古洋红色，回忆童年',
    primary: '#bc6574',
    primaryLight: '#faf1f3',
    primaryHover: '#aa5463',
    tabSelected: '#bc6574',
    navBg: '#bc6574',
    navText: 'white'
  },
  {
    id: 'theme_eve',
    name: '新年红',
    desc: '张灯结彩红，满堂欢喜',
    primary: '#e74a43',
    primaryLight: '#fdf0ef',
    primaryHover: '#c93730',
    tabSelected: '#e74a43',
    navBg: '#e74a43',
    navText: 'white'
  },
  {
    id: 'theme_neon',
    name: '霓虹',
    desc: '冷光深石灰，低调极客',
    primary: '#4a515a',
    primaryLight: '#f1f3f5',
    primaryHover: '#3c444c',
    tabSelected: '#4a515a',
    navBg: '#4a515a',
    navText: 'white'
  },
  {
    id: 'theme_cyberpunk',
    name: '赛博朋克',
    desc: '未来夜空蓝，科技锐利',
    primary: '#416984',
    primaryLight: '#edf3f7',
    primaryHover: '#385a72',
    tabSelected: '#416984',
    navBg: '#416984',
    navText: 'white'
  },
  {
    id: 'theme_cute',
    name: '可爱',
    desc: '香浓奶酪黄，温暖治愈',
    primary: '#f7b95c',
    primaryLight: '#fef9ee',
    primaryHover: '#e7a849',
    tabSelected: '#f7b95c',
    navBg: '#f7b95c',
    navText: 'white'
  },
  {
    id: 'theme_game',
    name: '复古游戏',
    desc: '经典游戏灰，情怀历久',
    primary: '#706e6e',
    primaryLight: '#f4f4f4',
    primaryHover: '#616060',
    tabSelected: '#706e6e',
    navBg: '#706e6e',
    navText: 'white'
  },
  {
    id: 'theme_simple_warm',
    name: '极简暖',
    desc: '温润落樱粉，柔和纯净',
    primary: '#ec9b9e',
    primaryLight: '#fdf6f6',
    primaryHover: '#dd878a',
    tabSelected: '#ec9b9e',
    navBg: '#ec9b9e',
    navText: 'white'
  },
  {
    id: 'theme_simple_cold',
    name: '极简冷',
    desc: '清冽冷月灰，静谧安然',
    primary: '#8a9bac',
    primaryLight: '#f3f6f9',
    primaryHover: '#78899b',
    tabSelected: '#8a9bac',
    navBg: '#8a9bac',
    navText: 'white'
  },
  {
    id: 'theme_milk',
    name: '乳制品',
    desc: '纯真晴空蓝，纯粹甘甜',
    primary: '#65aade',
    primaryLight: '#f1f8fc',
    primaryHover: '#589acd',
    tabSelected: '#65aade',
    navBg: '#65aade',
    navText: 'white'
  },
  {
    id: 'theme_break',
    name: '岁岁平安',
    desc: '福运喜庆粉，迎祥纳福',
    primary: '#ec7a78',
    primaryLight: '#fdf3f3',
    primaryHover: '#d96e6c',
    tabSelected: '#ec7a78',
    navBg: '#ec7a78',
    navText: 'white'
  },
  {
    id: 'theme_sihua',
    name: '纵享丝滑',
    desc: '醇厚摩卡棕，丝滑柔顺',
    primary: '#a06749',
    primaryLight: '#f7f1ed',
    primaryHover: '#8e583c',
    tabSelected: '#a06749',
    navBg: '#a06749',
    navText: 'white'
  },
  {
    id: 'theme_hamburger',
    name: 'V我50',
    desc: '枫叶暗红，食指大动',
    primary: '#5f0906',
    primaryLight: '#f9eeed',
    primaryHover: '#500604',
    tabSelected: '#5f0906',
    navBg: '#5f0906',
    navText: 'white'
  },
  {
    id: 'theme_sushi',
    name: '爱吃寿司',
    desc: '深海沉静蓝，鲜美醇正',
    primary: '#2a366b',
    primaryLight: '#eceff7',
    primaryHover: '#202a54',
    tabSelected: '#2a366b',
    navBg: '#2a366b',
    navText: 'white'
  }
];

function hexToRgbTuple(hex) {
  const clean = String(hex || '#384f8f').replace('#', '');
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return [56, 79, 143];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbTupleToHex(r, g, b) {
  return '#' + [r, g, b]
    .map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
    .join('');
}

function mixHexColor(hex1, hex2, weight1) {
  const [r1, g1, b1] = hexToRgbTuple(hex1);
  const [r2, g2, b2] = hexToRgbTuple(hex2);
  const w2 = 1 - weight1;
  return rgbTupleToHex(r1 * weight1 + r2 * w2, g1 * weight1 + g2 * w2, b1 * weight1 + b2 * w2);
}

// 为全部 30 款主题自动派生深色模式同色系调色板（保留主题色系，深色模式下较浅色模式深一点）
PRESET_THEMES.forEach(item => {
  if (!item.darkPrimary) {
    item.darkPrimary = mixHexColor(item.primary, '#0d0e12', 0.68);
  }
  if (!item.darkHover) {
    item.darkHover = mixHexColor(item.primary, '#0d0e12', 0.54);
  }
  if (!item.darkLight) {
    item.darkLight = mixHexColor(item.primary, '#18191e', 0.24);
  }
  if (!item.darkBorder) {
    item.darkBorder = mixHexColor(item.primary, '#2b2c33', 0.55);
  }
  if (!item.darkText) {
    item.darkText = mixHexColor(item.primary, '#ffffff', 0.72);
  }
  if (!item.darkNavBg) {
    item.darkNavBg = item.darkPrimary;
  }
});

const DEFAULT_THEME_ID = 'meiyuan_blue';
const THEME_STORAGE_KEY = 'app_theme_id';
const APPEARANCE_STORAGE_KEY = 'settingThemeType'; // 'light' | 'dark'

// 运行时主题变动监听队列
const themeListeners = new Set();
let memoryAppearanceMode = null;

/**
 * 获取当前外观模式（全系统统一锁定为浅色模式）
 */
function getAppearanceMode() {
  return 'light';
}

/**
 * 判断当前是否处于深色状态（深色模式已彻底移除，恒为 false）
 */
function isDarkMode() {
  return false;
}

/**
 * 设置外观模式（仅支持 light，避免误开启深色）
 */
function setAppearanceMode(mode) {
  memoryAppearanceMode = 'light';
  try {
    if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
      wx.setStorageSync(APPEARANCE_STORAGE_KEY, 'light');
    }
  } catch (_) {}

  const theme = getCurrentTheme();
  applySystemTabBar(theme);
  applyNavigationBarColor(theme);
  broadcastThemeToActivePages(theme);

  themeListeners.forEach(listener => {
    try {
      if (typeof listener === 'function') {
        listener(theme, 'light');
      }
    } catch (_) {}
  });

  return 'light';
}

/**
 * 根据 ID 获取主题对象（带兜底）
 */
function getThemeById(themeId) {
  if (!themeId || typeof themeId !== 'string') {
    return PRESET_THEMES[0];
  }
  const found = PRESET_THEMES.find(t => t.id === themeId);
  return found || PRESET_THEMES[0];
}

/**
 * 获取当前已选主题
 */
function getCurrentTheme() {
  try {
    if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      const storedId = wx.getStorageSync(THEME_STORAGE_KEY);
      if (storedId) {
        return getThemeById(storedId);
      }
    }
  } catch (err) {
    console.warn('[ThemeService] getCurrentTheme storage error:', err);
  }
  return PRESET_THEMES[0];
}

/**
 * 将主题转换为 CSS 变量字符串（全系统统一采用高可读性、优雅一致的浅色变量）
 */
function getThemeCssVariables(theme) {
  const t = theme || getCurrentTheme();
  return [
    `--color-primary: ${t.primary};`,
    `--ui-primary: ${t.primary};`,
    `--ui-primary-light: ${t.primaryLight};`,
    `--color-primary-light: ${t.primaryLight};`,
    `--ui-primary-hover: ${mixHexColor(t.primary, '#000000', 0.12)};`,
    `--color-primary-hover: ${mixHexColor(t.primary, '#000000', 0.12)};`,
    `--color-primary-text: #ffffff;`,
    `--color-primary-border: ${mixHexColor(t.primary, '#000000', 0.18)};`,
    '--color-bg: #EDEDED;',
    '--color-background: #EDEDED;',
    '--color-page-soft: #f6f7fb;',
    '--color-card: #ffffff;',
    '--color-sub-bg: #ebebeb;',
    '--color-text: #1f2937;',
    '--color-text-title: #111827;',
    '--color-text-secondary: #6b7280;',
    '--color-text-muted: #9ca3af;',
    '--color-border: #e5e7eb;',
    '--ui-bg-page: #EDEDED;',
    '--ui-bg-page-soft: #f6f7fb;',
    '--ui-bg-card: #ffffff;',
    '--ui-bg-input: #f3f4f6;',
    '--ui-bg-input-hover: #e5e7eb;',
    '--ui-text-title: #111827;',
    '--ui-text-main: #374151;',
    '--ui-text-secondary: #6b7280;',
    '--ui-text-muted: #9ca3af;',
    '--ui-text-placeholder: #9ca3af;',
    '--ui-border: #e5e7eb;',
    '--ui-border-dark: #d1d5db;',
    '--weui-BG-0: #f6f7fb;',
    '--weui-BG-1: #ffffff;',
    '--weui-BG-2: #ffffff;',
    '--weui-BG-3: #f7f7f7;',
    '--weui-BG-4: #ededed;',
    '--weui-BG-5: #ffffff;',
    '--weui-FG-0: #111827;',
    '--weui-FG-0_5: rgba(0, 0, 0, 0.5);',
    '--weui-FG-1: #4b5563;',
    '--weui-FG-2: #6b7280;',
    '--weui-FG-3: rgba(0, 0, 0, 0.1);',
    '--weui-FG-4: rgba(0, 0, 0, 0.15);',
    '--weui-DIALOG-LINE-COLOR: #e5e7eb;',
    '--weui-BTN-DEFAULT-ACTIVE-BG: #f2f2f2;',
    '--weui-BG-COLOR-ACTIVE: #f5f5f5;'
  ].join(' ');
}

// 主题 ID 与朵朵 TabBar 图标切图后缀映射（覆盖全部30款主题）
const THEME_ICON_SUFFIX = {
  meiyuan_blue: 'blue',
  duoduo_pink: 'pink',
  sunset_orange: 'orange',
  mint_green: 'green',
  dark_gold: 'black',
  theme_yellow: 'yellow',
  theme_cyan: 'cyan',
  theme_navy: 'navy',
  theme_purple: 'purple',
  theme_icecream: 'icecream',
  theme_seaside: 'seaside',
  theme_halloween: 'halloween',
  theme_zoo: 'zoo',
  theme_vending: 'vending',
  theme_green_field: 'green_field',
  theme_nut: 'nut',
  theme_animal: 'animal',
  theme_pixel: 'pixel',
  theme_eve: 'eve',
  theme_neon: 'neon',
  theme_cyberpunk: 'cyberpunk',
  theme_cute: 'cute',
  theme_game: 'game',
  theme_simple_warm: 'simple_warm_on',
  theme_simple_cold: 'simple_cold_on',
  theme_milk: 'milk',
  theme_break: 'pink',
  theme_sihua: 'sihua',
  theme_hamburger: 'hamburger',
  theme_sushi: 'sushi'
};

// 系统原生 TabBar 配置列表（与 app.json 一致）
const TAB_BAR_ITEMS = [
  { index: 0, text: '首页', key: 'alumni' },
  { index: 1, text: '消息', key: 'message' },
  { index: 2, text: '我的', key: 'my' }
];

/**
 * 应用系统层面的 TabBar 样式（文字高亮色 + 图标随主题色动态联动）
 */
function applySystemTabBar(theme) {
  const t = theme || getCurrentTheme();
  const themeSuffix = (t && THEME_ICON_SUFFIX[t.id]) || 'blue';

  if (typeof wx !== 'undefined') {
    // 1. 动态设置 TabBar 选中文字颜色与底色（统一为精致清爽的纯白色底）
    if (typeof wx.setTabBarStyle === 'function') {
      try {
        wx.setTabBarStyle({
          color: '#a1a1a1',
          selectedColor: t.tabSelected || t.primary,
          backgroundColor: '#ffffff',
          borderStyle: 'white'
        });
      } catch (e) {
        // 在非 TabBar 页面调用可能会抛错，优雅忽略
      }
    }

    // 2. 动态设置 TabBar 各项图标（首页/消息/我的 随主题色无缝切换）
    if (typeof wx.setTabBarItem === 'function') {
      TAB_BAR_ITEMS.forEach(item => {
        try {
          wx.setTabBarItem({
            index: item.index,
            text: item.text,
            iconPath: `images/tabBar/tab_btn_${item.key}_no.png`,
            selectedIconPath: `images/tabBar/tab_btn_${item.key}_${themeSuffix}.png`
          });
        } catch (e) {
          // 优雅容错
        }
      });
    }
  }
}

/**
 * 应用微信原生导航栏色彩
 */
function applyNavigationBarColor(theme, customNavBg, customNavText) {
  const t = theme || getCurrentTheme();
  if (typeof wx !== 'undefined' && typeof wx.setNavigationBarColor === 'function') {
    try {
      const front = (customNavText || t.navText) === 'black' ? '#000000' : '#ffffff';
      const bg = customNavBg || t.navBg || t.primary;
      wx.setNavigationBarColor({
        frontColor: front,
        backgroundColor: bg,
        animation: {
          duration: 150,
          timingFunc: 'easeIn'
        }
      });
    } catch (e) {
      // 优雅容错
    }
  }
}

/**
 * 实时同步并广播给当前所有活跃的 Page 页面
 */
function broadcastThemeToActivePages(theme) {
  if (typeof getCurrentPages !== 'function') return;
  try {
    const pages = getCurrentPages();
    if (!Array.isArray(pages)) return;
    const style = getThemeCssVariables(theme);
    pages.forEach(page => {
      if (!page || typeof page.setData !== 'function') return;
      page.setData({
        currentTheme: theme,
        theme: theme,
        isDark: false,
        weuiTheme: 'light',
        themeStyle: style
      });
    });
  } catch (e) {
    console.warn('[ThemeService] broadcastThemeToActivePages error:', e);
  }
}

/**
 * 设置并切换新主题
 */
function setTheme(themeId) {
  const theme = getThemeById(themeId);
  try {
    if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
      wx.setStorageSync(THEME_STORAGE_KEY, theme.id);
    }
  } catch (err) {
    console.warn('[ThemeService] setTheme storage error:', err);
  }

  // 1. 联动系统原生能力 (TabBar + 原生导航栏)
  applySystemTabBar(theme);
  applyNavigationBarColor(theme);

  // 2. 跨页面即时刷新当前栈内所有页面
  broadcastThemeToActivePages(theme);

  // 3. 广播给已注册的订阅者
  themeListeners.forEach(listener => {
    try {
      if (typeof listener === 'function') {
        listener(theme);
      }
    } catch (err) {
      console.error('[ThemeService] listener error:', err);
    }
  });

  return theme;
}

/**
 * 订阅主题变动
 */
function subscribeThemeChange(listener) {
  if (typeof listener === 'function') {
    themeListeners.add(listener);
  }
  return () => {
    themeListeners.delete(listener);
  };
}

/**
 * 快捷为当前页面应用主题（同时设置 themeStyle 和导航栏色彩）
 */
function applyThemeToPage(pageInstance) {
  const theme = getCurrentTheme();
  const dark = isDarkMode();
  const activePrimary = dark
    ? (theme.darkPrimary || mixHexColor(theme.primary, '#0d0e12', 0.68))
    : theme.primary;
  if (pageInstance && typeof pageInstance.setData === 'function') {
    try {
      pageInstance.setData({
        theme,
        currentTheme: theme,
        themePrimary: activePrimary,
        isDark: dark,
        weuiTheme: dark ? 'dark' : 'light',
        themeStyle: getThemeCssVariables(theme)
      });
    } catch (e) {
      // 容错处理
    }
  }
  applyNavigationBarColor(theme);
  applySystemTabBar(theme);
}

/**
 * 全局 Page 生命周期自动注入（消除单页面漏调 applyThemeToPage 的隐患）
 */
function installGlobalPageThemeHook() {
  const globalObj = typeof globalThis !== 'undefined'
    ? globalThis
    : (typeof global !== 'undefined' ? global : null);
  const currentPageCtor = (typeof Page === 'function' ? Page : (globalObj && globalObj.Page));
  if (typeof currentPageCtor !== 'function' || currentPageCtor.__themeHookInstalled) {
    return currentPageCtor;
  }

  const wrappedPage = function (config) {
    if (!config || typeof config !== 'object') {
      return currentPageCtor(config);
    }
    const origOnLoad = config.onLoad;
    const origOnShow = config.onShow;

    config.onLoad = function (...args) {
      try {
        applyThemeToPage(this);
      } catch (_) {}
      if (typeof origOnLoad === 'function') {
        return origOnLoad.apply(this, args);
      }
    };

    config.onShow = function (...args) {
      try {
        applyThemeToPage(this);
      } catch (_) {}
      if (typeof origOnShow === 'function') {
        return origOnShow.apply(this, args);
      }
    };

    return currentPageCtor(config);
  };

  wrappedPage.__themeHookInstalled = true;
  wrappedPage.__rawPage = currentPageCtor;

  try {
    if (typeof Page === 'function') {
      // eslint-disable-next-line no-global-assign
      Page = wrappedPage;
    }
  } catch (_) {}
  if (globalObj) {
    try {
      globalObj.Page = wrappedPage;
    } catch (_) {}
  }
  return wrappedPage;
}

module.exports = {
  PRESET_THEMES,
  DEFAULT_THEME_ID,
  THEME_STORAGE_KEY,
  THEME_ICON_SUFFIX,
  TAB_BAR_ITEMS,
  getThemeById,
  getCurrentTheme,
  getThemeCssVariables,
  applySystemTabBar,
  applyNavigationBarColor,
  applyThemeToPage,
  installGlobalPageThemeHook,
  setTheme,
  subscribeThemeChange,
  APPEARANCE_STORAGE_KEY,
  getAppearanceMode,
  setAppearanceMode,
  isDarkMode
};
