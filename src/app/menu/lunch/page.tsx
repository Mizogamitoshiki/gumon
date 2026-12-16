import type { Metadata } from "next";
import { pageMetadata, SERVICE_NOTE } from "@/lib/site";
import { getFoodCategory } from "@/lib/menu";
import MenuDetailPage from "@/components/menu/MenuDetailPage";

// タイトル末尾はルート layout の template で「｜ 中国料理 愚問（貝塚）」が付く
export const metadata: Metadata = {
  ...pageMetadata({
    title: "ランチ・昼のお品書き — 貝塚駅 徒歩10分",
    description:
      `泉州・貝塚駅 東出口より徒歩約10分、中国料理 愚問のランチ。営業 11:30–15:00(L.O.14:30)。${SERVICE_NOTE}ランチの品目と価格をご覧いただけます。ご予約・ご確認は072-430-6038。`,
    path: "/menu/lunch",
  }),
};

export default function Page() {
  return <MenuDetailPage category={getFoodCategory("lunch")!} />;
}
