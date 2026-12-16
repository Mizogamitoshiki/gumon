import type { Metadata } from "next";
import { pageMetadata, SERVICE_NOTE } from "@/lib/site";
import { getFoodCategory } from "@/lib/menu";
import MenuDetailPage from "@/components/menu/MenuDetailPage";

const COURSE = getFoodCategory("course")!;

// 看板のコース(愚問コース)の名前と価格は CMS が出典。description に直書きすると
// 価格改定のたびに二重管理になるため、ビルド時に品目から組み立てる。
// 該当品目が無くなった場合は、その一文ごと落ちる(嘘が残らない)。
const flagship = COURSE.items.find((i) => i.name.startsWith("愚問コース"));
// 価格は CMS の表記のまま(税抜「¥5,000 + tax」)。文中で読めるよう「は…。」で区切る
const flagshipLine = flagship ? `全10品の${flagship.name}は${flagship.price}。` : "";

// タイトル末尾はルート layout の template で「｜ 中国料理 愚問（貝塚）」が付く
export const metadata: Metadata = {
  ...pageMetadata({
    title: "コース・宴会（飲み放題付き）— 貝塚の中華",
    description:
      `貝塚の中国料理 愚問のコース・ご宴会。${flagshipLine}` +
      `ほかに人数・ご予算に合わせた飲み放題付きの宴会コースをご用意します。貝塚駅徒歩約10分。${SERVICE_NOTE}ご相談は072-430-6038。`,
    path: "/menu/course",
  }),
};

export default function Page() {
  return <MenuDetailPage category={COURSE} />;
}
