import Link from "next/link";
import { DetailPhoto, GuidePage, guideMetadata } from "@/components/info/GuidePage";
import styles from "@/components/info/GuideHero.module.css";
import GuideHero from "@/components/info/GuideHero";
import InfoSection from "@/components/info/InfoSection";
import TelCta from "@/components/info/TelCta";
import MapoTouch from "@/components/mapo-touch/MapoTouch";
import { getFoodCategory } from "@/lib/menu";
import { HOURS } from "@/lib/site";

const path = "/mapo-tofu";
const title = "愚問の麻婆豆腐";
const dinner = getFoodCategory("dinner")!.items;
const mapo = dinner.find(i => i.name === "麻婆豆腐");
const guide = {
  photo: "/mapo-tofu.webp", alt: "中国料理 愚問の麻婆豆腐",
  path, title: "貝塚で味わう麻婆豆腐と小皿中華",
  description: "貝塚駅から徒歩約10分、貝塚セルシー内の中国料理 愚問。四川山椒のしびれと豆板醤のコクが特徴の麻婆豆腐に、点心や酢豚を合わせる夜のお食事をご紹介します。",
};
export const metadata = guideMetadata(guide);

export default function Page() {
  return (
    <GuidePage guide={guide} name={title}>
      <GuideHero title={title} photo={guide.photo} alt={guide.alt} jump="辛さと価格を見る" overlay={<MapoTouch />}
        intro="ひと口目は四川山椒の香り。豆腐を崩すと、豆板醤のコクと舌に残るしびれが重なります。" />
      <div id="details" className={styles.body}>
        <InfoSection eyebrow="SICHUAN PEPPER" title="辛さとしびれ">
          <div className="gm-info-prose">
            {mapo && (
              <dl>
                <div><dt>{mapo.name}</dt><dd>{mapo.price}</dd></div>
                {mapo.spicy && <div><dt>辛さの目安</dt><dd>{["控えめ", "中辛", "辛口"][mapo.spicy - 1]}</dd></div>}
              </dl>
            )}
            <p>唐辛子のじんわりとした辛さと、四川山椒の舌がぴりっとする感覚。愚問の麻婆豆腐では、この二つを一緒に味わえます。辛さが気になる方は、ご注文の前に「山椒のしびれが苦手」など、お好みをお聞かせください。</p>
          </div>
          <DetailPhoto src="/dishes.webp" alt="麻婆豆腐を中心に点心や小皿を囲む食卓" />
        </InfoSection>
        <InfoSection eyebrow="SMALL PLATES" title="二人で囲むなら">
          <div className="gm-info-prose">
            <p>まずは小籠包をひとつずつ。熱いスープと餡の旨みを楽しんでから、麻婆豆腐を取り分けて。もう一皿には、酸味と甘みのある酢豚がおすすめです。</p>
            <p>夜の営業は{HOURS.dinner.opens}から{HOURS.dinner.closes}まで。ラストオーダーは{HOURS.dinner.lo}です。昼と夜でお品書きが異なります。</p>
          </div>
          <div className="gm-info-links">
            <Link className="gm-detail-link" href="/menu/dinner">夜の小皿と点心 →</Link>
            <Link className="gm-detail-link" href="/menu/drink">紹興酒と飲み物 →</Link>
            <Link className="gm-detail-link" href="/menu/lunch">ランチのお品書き →</Link>
          </div>
          <TelCta />
        </InfoSection>
      </div>
    </GuidePage>
  );
}
