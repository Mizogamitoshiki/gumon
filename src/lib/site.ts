import { regularOpeningDays, weeklySummary } from "./calendar";

// サイト共通の実在情報(SEO・構造化データ・sitemap が参照する単一の出典)。
// 出典: gumon.owst.jp(公式・2026-07-03取得)

// 正規URL(canonical / OG / sitemap の絶対 URL の基点)。
// カスタムドメイン gumon0624.com を 2026-08-18 に接続(Amplify + Route 53)。
// Amplify にも環境変数 NEXT_PUBLIC_SITE_URL を同値で設定済み。
// www.gumon0624.com は Amplify の 301 で apex に寄せるため、ここは常に www なしの apex。
// (フォールバックが本番と別ドメインだとインデックスを阻害するため、
//  ドメイン移行時はこの値と src/app/llms.txt/guide.txt 内の URL を必ず揃える)
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://gumon0624.com";

export const SITE_NAME = "中国料理 愚問（GUMON）";
export const TEL_DISPLAY = "072-430-6038";
export const TEL_LINK = "tel:0724306038";

// SNS・外部予約。実 URL が届き次第ここだけ差し替える(TODO)。
// ※ホットペッパーは成約手数料が発生するため、UI 上は電話予約を常に主役にし、
//   Web 予約はセカンダリ+「お電話がいちばんありがたい」の一文を添える方針
// 公式アカウント(オーナー提供 2026-07-24。共有トークン igsh は外した正規URL)
export const INSTAGRAM_URL = "https://www.instagram.com/gumon_kaizuka/";
// 実店舗ページ(オーナー提供 2026-07-22)
export const HOTPEPPER_URL = "https://www.hotpepper.jp/strJ003850704/";

// Google マップ上の当店(CID 固定リンク)。ローカル検索の主戦場なので
// hasMap / sameAs の両方でこの URL を指し、同一エンティティだと明示する。
// ※2026-08-18 時点でオーナー確認(claim)は未実施 — 確認後に GBP 側の
//   ウェブサイト欄を gumon.owst.jp から gumon0624.com へ差し替えること
export const GOOGLE_MAPS_URL = "https://maps.google.com/?cid=18091006304497056848";
// 第三者グルメDB。実在の裏取りと引用元として AI/検索の双方に効く
export const TABELOG_URL = "https://tabelog.com/osaka/A2705/A270502/27145831/";
export const YAHOO_MAP_URL = "https://map.yahoo.co.jp/v3/place/kzOXGX5aWHc";

export const ADDRESS = {
  full: "大阪府貝塚市加神1-4-26 貝塚セルシー",
  postalCode: "597-0071",
  region: "大阪府",
  locality: "貝塚市",
  street: "加神1-4-26 貝塚セルシー",
  postalCountry: "JP",
};

// 店舗の座標。Google マップ上の当店の登録ピンから取得(2026-08-18)。
// Plus Code "C9R4+P5 貝塚市" のデコード結果と place URL の値が一致することを確認済み。
export const GEO = { lat: 34.4418027, lng: 135.3554601 } as const;

export const STATION = "南海本線・水間鉄道 貝塚駅 東出口より徒歩約10分";

// 店の位置づけ(Instagram 公式プロフィールの自己紹介「呑める小皿中華」と、
// 看板品「愚問小皿御膳」に基づく。検索・AI回答で「貝塚セルシー」「小皿中華」
// と結び付けてもらうための一次情報)
export const TAGLINE = "問いを重ね、一皿に答える。";
export const POSITIONING = "貝塚セルシー内の、呑める小皿中華";
export const BUILDING = "貝塚セルシー";

// 設備・支払い。出典: 店が管理する公式ページ gumon.owst.jp の「店舗情報」
// (2026-08-21 取得)。座席・駐車場・支払いは来店前の定番の質問で、
// 「愚問 貝塚 駐車場」は Google の関連検索にも出るため明記する。
// ※喫煙可否は公式ページ自身が「正しい情報はお店へ」と注記しているため載せない
export const FACILITY = {
  seats: 18,
  counter: true,
  privateRoom: false,
  charter: "貸切可(最大18名)",
  parking: "専用駐車場なし",
  kids: "お子さま連れ歓迎",
} as const;
export const PAYMENT = {
  cards: ["VISA", "Mastercard", "American Express", "Diners Club", "JCB", "Discover", "銀聯"],
  eMoney: ["楽天Edy", "WAON", "Suica", "PASMO", "nanaco", "ICOCA", "iD", "QUICPay", "Apple Pay"],
  qr: ["COIN+", "PayPay", "楽天ペイ", "d払い", "au PAY", "メルペイ", "FamiPay", "Alipay", "WeChat Pay"],
} as const;

export const HOURS = {
  lunch: { opens: "11:30", closes: "15:00", lo: "14:30" },
  dinner: { opens: "18:00", closes: "23:30", lo: "23:00" },
  closed: "なし(無休)",
};

// schema.org OpeningHoursSpecification。CMS の毎週の決まり(期限なし)で
// 昼/夜を開ける曜日を絞り、時間指定の曜日はその時間で 1 件ずつ足す
const OPENING_HOURS_SPEC = (() => {
  const days = regularOpeningDays();
  const spec: { "@type": "OpeningHoursSpecification"; dayOfWeek: string[]; opens: string; closes: string }[] = [];
  if (days.lunch.length)
    spec.push({
      "@type": "OpeningHoursSpecification",
      dayOfWeek: days.lunch,
      opens: HOURS.lunch.opens,
      closes: HOURS.lunch.closes,
    });
  if (days.dinner.length)
    spec.push({
      "@type": "OpeningHoursSpecification",
      dayOfWeek: days.dinner,
      opens: HOURS.dinner.opens,
      closes: HOURS.dinner.closes,
    });
  for (const c of days.custom)
    spec.push({
      "@type": "OpeningHoursSpecification",
      dayOfWeek: [c.day],
      opens: c.opens,
      closes: c.closes,
    });
  return spec;
})();

const weekly = weeklySummary();
export const SERVICE_NOTE = weekly ? weekly + "。" : "定休日なし。";

export const MENU_PATHS: Record<string, string> = {
  LUNCH: "/menu/lunch",
  DINNER: "/menu/dinner",
  COURSE: "/menu/course",
  DRINK: "/menu/drink",
};

export const menuId = (path: string) => `${SITE_URL}${path}#menu`;

// schema.org Restaurant(ローカルSEOの中核)。
// 載せるのは裏取りできた事実のみ(実在性の原則)。座標は Google マップ上の
// 当店ピンで確認済み(2026-08-18)。Instagram は公式確認済み(2026-07-24)。
// 未確認のもの(駐車場・喫煙可否・評価)は引き続き載せない
export const RESTAURANT_JSONLD = {
  "@context": "https://schema.org",
  "@type": "Restaurant",
  // 全ページの Restaurant / WebSite / Menu が同一エンティティを指すための固定 ID
  "@id": `${SITE_URL}/#restaurant`,
  name: SITE_NAME,
  alternateName: ["愚問", "GUMON", "ぐもん", "中国料理 愚問 貝塚"],
  slogan: TAGLINE,
  description:
    "問いを重ね、一皿に答える。大阪・泉州エリア(貝塚市)の中国料理店。麻婆豆腐や酢豚、点心をはじめ、ランチ・ディナー・飲み放題付き宴会コースを提供。南海本線・水間鉄道 貝塚駅 東出口より徒歩約10分。",
  url: SITE_URL,
  sameAs: [
    INSTAGRAM_URL,
    GOOGLE_MAPS_URL,
    HOTPEPPER_URL,
    TABELOG_URL,
    YAHOO_MAP_URL,
  ],
  // リッチリザルト用に縦横比違いを複数渡す(Google 推奨: 16:9 / 4:3)
  image: [`${SITE_URL}/og.jpg`, `${SITE_URL}/dishes.webp`],
  telephone: "+81-72-430-6038",
  servesCuisine: ["中華料理", "四川料理", "点心", "小皿中華"],
  priceRange: "¥1,000-¥4,000",
  currenciesAccepted: "JPY",
  paymentAccepted: ["現金", "クレジットカード", "電子マネー", "QRコード決済"].join(", "),
  acceptsReservations: true,
  // 席・貸切・駐車場(公式 gumon.owst.jp の店舗情報より)
  maximumAttendeeCapacity: FACILITY.seats,
  amenityFeature: [
    { "@type": "LocationFeatureSpecification", name: "カウンター席", value: true },
    { "@type": "LocationFeatureSpecification", name: "個室", value: false },
    { "@type": "LocationFeatureSpecification", name: "貸切", value: true },
    { "@type": "LocationFeatureSpecification", name: "専用駐車場", value: false },
    { "@type": "LocationFeatureSpecification", name: "飲み放題", value: true },
  ],
  keywords: "貝塚 中華, 貝塚セルシー, 小皿中華, 貝塚駅 ランチ, 泉州 中華, 宴会 飲み放題",
  containedInPlace: { "@type": "Place", name: BUILDING },
  // 商圏の目安(泉州エリア) — ローカル検索・AI回答の地域文脈用
  areaServed: [
    "貝塚市",
    "岸和田市",
    "泉佐野市",
    "熊取町",
    "泉南市",
    "和泉市",
    "泉大津市",
    "忠岡町",
  ],
  hasMap: GOOGLE_MAPS_URL,
  geo: {
    "@type": "GeoCoordinates",
    latitude: GEO.lat,
    longitude: GEO.lng,
  },
  address: {
    "@type": "PostalAddress",
    addressCountry: ADDRESS.postalCountry,
    postalCode: ADDRESS.postalCode,
    addressRegion: ADDRESS.region,
    addressLocality: ADDRESS.locality,
    streetAddress: ADDRESS.street,
  },
  // 曜日ごとの営業は CMS の「毎週の決まり」(例: 毎週金曜はディナーのみ)を反映する。
  // 昼を開けない曜日は lunch の dayOfWeek から外れ、Google に正しい時間が伝わる
  openingHoursSpecification: OPENING_HOURS_SPEC,
  hasMenu: Object.values(MENU_PATHS).map((path) => ({
    "@type": "Menu",
    "@id": menuId(path),
    url: `${SITE_URL}${path}`,
  })),
} as const;

// schema.org WebSite — 検索結果の「サイト名」を gumon0624.com ではなく
// 「中国料理 愚問」と表示させるための構造化データ(Google のサイト名判定は
// WebSite の name / alternateName と og:site_name を参照する)。トップのみ出力
export const WEBSITE_JSONLD = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": `${SITE_URL}/#website`,
  url: `${SITE_URL}/`,
  name: SITE_NAME,
  alternateName: ["愚問", "GUMON"],
  inLanguage: "ja",
  publisher: { "@id": `${SITE_URL}/#restaurant` },
} as const;

// 各ページの <title>/description/canonical/OG/Twitter を一箇所で組み立てる。
// これまで OG は layout の既定値(トップの文言)が全ページに出ていたため、
// メニューやアクセスを共有しても「トップのタイトル」が展開されていた。
// title は layout の template(「%s ｜ 中国料理 愚問（貝塚）」)で接尾される
export function pageMetadata(input: {
  title: string;
  description: string;
  path: string; // "/" または "/menu/dinner" のような先頭スラッシュ付きパス
  ogTitle?: string; // 省略時は title + 屋号
}) {
  const url = `${SITE_URL}${input.path}`;
  const ogTitle = input.ogTitle ?? `${input.title} ｜ ${SITE_NAME}`;
  return {
    title: input.title,
    description: input.description,
    alternates: { canonical: url },
    openGraph: {
      type: "website" as const,
      locale: "ja_JP",
      siteName: SITE_NAME,
      url,
      title: ogTitle,
      description: input.description,
      images: [
        {
          url: "/og.jpg",
          width: 1200,
          height: 630,
          type: "image/jpeg",
          alt: "中国料理 愚問の料理（麻婆豆腐・小籠包・点心）",
        },
      ],
    },
    twitter: {
      card: "summary_large_image" as const,
      title: ogTitle,
      description: input.description,
      images: ["/og.jpg"],
    },
  };
}
