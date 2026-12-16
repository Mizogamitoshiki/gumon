import type { Metadata } from "next";
import { pageMetadata, SERVICE_NOTE } from "@/lib/site";
import { getFoodCategory } from "@/lib/menu";
import MenuDetailPage from "@/components/menu/MenuDetailPage";

// タイトル末尾はルート layout の template で「｜ 中国料理 愚問（貝塚）」が付く
export const metadata: Metadata = {
  ...pageMetadata({
    title: "ディナー・夜のお品書き — 貝塚駅 徒歩10分",
    description:
      `泉州・貝塚駅 東出口より徒歩約10分、中国料理 愚問のディナー。営業 18:00–23:30(L.O.23:00)。${SERVICE_NOTE}小皿中華と点心のお品書き。夜の予算目安は3,000〜4,000円。ご予約は072-430-6038。`,
    path: "/menu/dinner",
  }),
};

export default function Page() {
  return <MenuDetailPage category={getFoodCategory("dinner")!} />;
}
