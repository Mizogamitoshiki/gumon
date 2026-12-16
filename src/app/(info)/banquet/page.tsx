import Link from "next/link";
import { DetailPhoto, GuidePage, guideMetadata } from "@/components/info/GuidePage";
import styles from "@/components/info/GuideHero.module.css";
import GuideHero from "@/components/info/GuideHero";
import InfoSection from "@/components/info/InfoSection";
import TelCta from "@/components/info/TelCta";
import { getFoodCategory } from "@/lib/menu";
import { FACILITY, STATION } from "@/lib/site";

const path = "/banquet";
const title = "宴会と貸切";
const course = getFoodCategory("course")?.items.find(i => i.name.startsWith("愚問コース"));
// CMS が「全○品 ── 料理／料理…」の形式のときだけ一覧に分ける。
const listing = course?.desc?.match(/^(全\d+品)\s*─+\s*(.+?)(（内容は変更になる場合があります）)?$/);
const guide = {
  photo: "/dinner-table.webp", alt: "愚問の小皿中華が並ぶ食卓",
  path, title: "貝塚の中華で宴会・貸切｜飲み放題付きコース",
  description: `貝塚駅から徒歩約10分。貝塚セルシーの中国料理 愚問は最大${FACILITY.seats}名まで貸切可能。飲み放題付きコースの料理と料金、貸切の相談方法、集合場所をご案内します。`,
};
export const metadata = guideMetadata(guide);

export default function Page() {
  return (
    <GuidePage guide={guide} name={title}>
      <GuideHero title={title} photo={guide.photo} alt={guide.alt} jump="コースと料金を見る"
        intro={`全${FACILITY.seats}席の店を、ひと組で。貝塚での歓送迎会やご家族の集まりに、飲み放題付きの中華コースをご用意します。`} />
      <div id="details" className={styles.body}>
        <InfoSection eyebrow="COURSE" title="お料理とご予算">
          <div className="gm-info-prose">
            {course && (
              <>
                <dl>
                  <div><dt>{course.name}</dt><dd>{course.price}</dd></div>
                </dl>
                {listing ? (
                  <>
                    <strong>{listing[1]}のお献立</strong>
                    <ul>{listing[2].split("／").map((dish, index) => <li key={index}>{dish}</li>)}</ul>
                    {listing[3] && <p className="gm-info-note">{listing[3]}</p>}
                  </>
                ) : <p>{course.desc}</p>}
              </>
            )}
            <p>ご予算に合わせた宴会をご希望の場合は、飲み物を含めたお一人あたりの上限をお伝えください。</p>
          </div>
          <div className="gm-info-links">
            <Link className="gm-detail-link" href="/menu/course">コースを見比べる →</Link>
          </div>
          <DetailPhoto src="/drink-shelf.webp" alt="愚問の棚に並ぶお酒" />
        </InfoSection>
        <InfoSection eyebrow="PRIVATE DINING" title="貸切のご相談">
          <div className="gm-info-prose">
            <dl>
              <div><dt>貸切人数</dt><dd>最大{FACILITY.seats}名</dd></div>
              <div><dt>お席</dt><dd>カウンターあり・個室なし</dd></div>
              <div><dt>最寄り駅</dt><dd>{STATION}</dd></div>
            </dl>
            <p>お電話では「○月○日の夜、○名で貸切を希望しています」とお伝えください。貸切できる人数や料金、飲み放題の時間、人数変更の期限もご予約の際にご確認ください。</p>
            <p>集合場所は貝塚セルシー内の中国料理 愚問です。専用駐車場はございません。</p>
          </div>
          <TelCta lead="ご希望の日にちと人数をお聞かせください。" label="電話で貸切を相談する" showWebReserve={false} />
        </InfoSection>
      </div>
    </GuidePage>
  );
}
