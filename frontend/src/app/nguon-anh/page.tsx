import type { Metadata } from "next";

import { PageBanner } from "@/components/layout/PageBanner";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Nguồn ảnh"),
    description: t("Tác giả và giấy phép của các ảnh minh họa dùng trên Góp Mầm."),
    alternates: { canonical: "/nguon-anh" },
  };
}

type Credit = {
  file: string;
  usage: string;
  author: string;
  source: string;
  license: string;
  licenseUrl?: string;
};

/** Ảnh chụp tại Việt Nam, lấy từ Wikimedia Commons; giấy phép CC BY/CC BY-SA yêu cầu ghi tác giả và giấy phép. */
const CREDITS: Credit[] = [
  {
    file: "cover-mangrove.webp",
    usage: "Trang chủ, đăng nhập, lĩnh vực Môi trường",
    author: "Tdthanh.imer",
    source: "https://commons.wikimedia.org/wiki/File:Rung_ngap_man.jpg",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  {
    file: "cover-startup.webp",
    usage: "Trang chủ, đăng ký, lĩnh vực Khởi nghiệp",
    author: "Ann0611",
    source: "https://commons.wikimedia.org/wiki/File:Toong_Coworking_Space_in_Hanoi.jpg",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  {
    file: "cover-library.webp",
    usage: "Danh sách dự án, lĩnh vực Giáo dục",
    author: "USAID Vietnam",
    source:
      "https://commons.wikimedia.org/wiki/File:USAID_supports_deworming_medication_for_school_children_in_Bat_Xat_district_of_Lao_Cai_province_(14240589733).jpg",
    license: "Public domain",
  },
  {
    file: "cover-health.webp",
    usage: "Lĩnh vực Y tế; chủ đề khám mắt, khám cho trẻ",
    author: "USAID Vietnam",
    source:
      "https://commons.wikimedia.org/wiki/File:Eye_screening_for_kindergarten_children_in_Quoc_Oai_district_of_Hanoi_(14124337307).jpg",
    license: "Public domain",
  },
  {
    file: "cover-beach.webp",
    usage: "Lĩnh vực Môi trường; chủ đề dọn rác, tái chế, phân loại rác",
    author: "USAID Vietnam",
    source:
      "https://commons.wikimedia.org/wiki/File:Beach_Clean-up_Day_in_Ha_Long_Bay_(32141235961).jpg",
    license: "Public domain",
  },
  {
    file: "cover-farm.webp",
    usage: "Lĩnh vực Nông nghiệp",
    author: "Benjamin Smith",
    source: "https://commons.wikimedia.org/wiki/File:H%E1%BA%A1_Th%C3%A0nh,_H%C3%A0_Giang,_Vietnam_-_5.jpg",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  {
    file: "cover-highland.webp",
    usage: "Lĩnh vực Nông nghiệp",
    author: "Benjamin Smith",
    source: "https://commons.wikimedia.org/wiki/File:%C4%90%E1%BB%93ng_V%C4%83n,_Vietnam_-_7.jpg",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  {
    file: "cover-market.webp",
    usage: "Lĩnh vực Khởi nghiệp",
    author: "Truth'soutthere",
    source: "https://commons.wikimedia.org/wiki/File:B%E1%BA%AFc_H%C3%A0_Sunday_market,_Vietnam_-_20131027-02.JPG",
    license: "CC BY-SA 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
  },
  {
    file: "cover-computer.webp",
    usage: "Lĩnh vực Công nghệ",
    author: "AHS",
    source: "https://commons.wikimedia.org/wiki/File:Co_so_vat_chat_IAS.JPG",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  {
    file: "cover-robot.webp",
    usage: "Chủ đề robot, STEM",
    author: "Lưu Ly",
    source: "https://commons.wikimedia.org/wiki/File:Robocom_Vietnam_2.jpg",
    license: "CC BY 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/",
  },
  {
    file: "cover-reading.webp",
    usage: "Lĩnh vực Giáo dục",
    author: "AHS",
    source: "https://commons.wikimedia.org/wiki/File:HOC_SINH_IPS.JPG",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  {
    file: "cover-clinic.webp",
    usage: "Lĩnh vực Y tế, Người cao tuổi; chủ đề trạm y tế, khám bệnh",
    author: "JoAnn Moravac, U.S. Army",
    source: "https://commons.wikimedia.org/wiki/File:Elderly_vietnamese_man_gets_examined.jpg",
    license: "Public domain",
  },
  {
    file: "cover-music.webp",
    usage: "Lĩnh vực Văn hóa nghệ thuật",
    author: "Ba Be National Park",
    source: "https://commons.wikimedia.org/wiki/File:Then_Singing.JPG",
    license: "CC BY-SA 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
  },
  {
    file: "cover-lantern.webp",
    usage: "Lĩnh vực Văn hóa nghệ thuật",
    author: "Isabell Schulz",
    source: "https://commons.wikimedia.org/wiki/File:Making_lanterns_in_Hoi_An_(45693469494).jpg",
    license: "CC BY-SA 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/",
  },  {
    file: "cover-solar.webp",
    usage: "Chủ đề năng lượng mặt trời",
    author: "USAID Vietnam",
    source:
      "https://commons.wikimedia.org/wiki/File:USAID_Facilitates_Private_Sector_Investment_in_Solar_Energy_(23877194678).jpg",
    license: "Public domain",
  },
  {
    file: "cover-swim.webp",
    usage: "Chủ đề học bơi, phòng đuối nước",
    author: "AusAID / Department of Foreign Affairs and Trade",
    source:
      "https://commons.wikimedia.org/wiki/File:Australian-funded_Learn_to_Swim_Program_will_save_lives._Vietnam_2009._Photo-_AusAID_(10676177076).jpg",
    license: "CC BY 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by/2.0/",
  },
  {
    file: "cover-coffee.webp",
    usage: "Chủ đề cà phê",
    author: "Tycho",
    source: "https://commons.wikimedia.org/wiki/File:Coffee_blossom.JPG",
    license: "CC BY-SA 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
  },
  {
    file: "cover-bees.webp",
    usage: "Chủ đề nuôi ong",
    author: "Tuyencabr",
    source:
      "https://commons.wikimedia.org/wiki/File:Nu%C3%B4i_ong_m%E1%BA%ADt_t%E1%BA%A1i_Tr%C3%A2n_Ch%C3%A2u_C%C3%A1t_B%C3%A0.jpg",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  {
    file: "cover-meal.webp",
    usage: "Chủ đề bếp ăn, bữa trưa bán trú",
    author: "Jon Wick",
    source: "https://commons.wikimedia.org/wiki/File:Recess.jpg",
    license: "CC BY 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by/2.0/",
  },
  {
    file: "cover-vegetable.webp",
    usage: "Chủ đề trồng rau sạch",
    author: "Dinkum",
    source: "https://commons.wikimedia.org/wiki/File:Peasant_in_the_vegetable_garden.JPG",
    license: "CC0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
  },
  {
    file: "cover-seedling.webp",
    usage: "Chủ đề thủy canh, nhà kính",
    author: "Phương Huy",
    source:
      "https://commons.wikimedia.org/wiki/File:%C4%90%C3%A0_L%E1%BA%A1t_n%C4%83m_2018,_tr%E1%BB%93ng_rau_trong_nh%C3%A0_k%C3%ADnh_(gi%C3%A0n_rau_th%E1%BB%A7y_canh)_(1).jpg",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  {
    file: "cover-graduate.webp",
    usage: "Chủ đề học bổng, sinh viên",
    author: "CRS / USAID Vietnam",
    source:
      "https://commons.wikimedia.org/wiki/File:Dong_A_University_IT_Program_for_Students_with_Disabilities.jpg",
    license: "Public domain",
  },
  {
    file: "cover-water.webp",
    usage: "Chủ đề nước sạch, giếng nước",
    author: "Tttrung",
    source:
      "https://commons.wikimedia.org/wiki/File:Gi%E1%BA%BFng_n%C6%B0%E1%BB%9Bc_%C4%91%C3%A1_ong.jpg",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  {
    file: "cover-bridge.webp",
    usage: "Chủ đề cầu dân sinh",
    author: "Kelcey Kinjo",
    source: "https://commons.wikimedia.org/wiki/File:Cau_khi_My_Tho.jpg",
    license: "CC BY 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by/2.0/",
  },
  {
    file: "cover-relief.webp",
    usage: "Lĩnh vực Cứu trợ thiên tai, Tình nguyện; chủ đề lũ lụt, cứu trợ",
    author: "USAID Vietnam",
    source:
      "https://commons.wikimedia.org/wiki/File:Flood_Relief_Beneficiary_Community_Members_in_Long_An_Province_(7438904860).jpg",
    license: "Public domain",
  },
  {
    file: "cover-elderly.webp",
    usage: "Lĩnh vực Người cao tuổi",
    author: "Peter van der Sluijs",
    source: "https://commons.wikimedia.org/wiki/File:Sitting_elderly_female_and_children_Vietnam.jpg",
    license: "CC BY-SA 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
  },
  {
    file: "cover-wheelchair.webp",
    usage: "Lĩnh vực Người khuyết tật; chủ đề xe lăn",
    author: "USAID Vietnam",
    source:
      "https://commons.wikimedia.org/wiki/File:USAID_Project_Supports_Rehabilitation_Department_for_Children_and_Wheelchair_Distribution_in_Danang_(9305239206).jpg",
    license: "Public domain",
  },
  {
    file: "cover-housing.webp",
    usage: "Lĩnh vực Nhà ở & hạ tầng nông thôn; chủ đề nhà tình thương",
    author: "Marissa Toohey, AVI / AusAID (Department of Foreign Affairs and Trade)",
    source:
      "https://commons.wikimedia.org/wiki/File:Housing_in_Vietnam._Australian_volunteer_Marissa_Toohey_worked_with_Habitat_for_Humanity_in_Vietnam_to_help_improve_basic_living_standards._Vietnam,_2010._Photo-_Marissa_Toohey,_AVI_-_AusAID_(10704006824).jpg",
    license: "CC BY 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by/2.0/",
  },
  {
    file: "cover-wildlife.webp",
    usage: "Lĩnh vực Bảo vệ động vật",
    author: "Superbass",
    source: "https://commons.wikimedia.org/wiki/File:2024-03-28-Pygathrix_cinerea_-3122.jpg",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  {
    file: "cover-football.webp",
    usage: "Lĩnh vực Thể thao cộng đồng",
    author: "Baophucminh53G",
    source:
      "https://commons.wikimedia.org/wiki/File:Naughty_boys_at_Trung_K%C3%ADnh_H%E1%BA%A1_Football_Ground_06-03-2026_E1.jpg",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  {
    file: "cover-memorial.webp",
    usage: "Lĩnh vực Tưởng niệm",
    author: "Liftold",
    source:
      "https://commons.wikimedia.org/wiki/File:Ngh%C4%A9a_trang_li%E1%BB%87t_s%C4%A9_Tr%C6%A1%E1%BB%9Dng_S%C6%A1n_2.JPG",
    license: "CC BY-SA 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
  },
  {
    file: "cover-catru.webp",
    usage: "Lĩnh vực Âm nhạc; chủ đề ca trù, nhạc cụ dân tộc",
    author: "Michael Coghlan",
    source: "https://commons.wikimedia.org/wiki/File:Ca_tr%C3%B9_performance.jpg",
    license: "CC BY-SA 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/",
  },
  {
    file: "cover-studio.webp",
    usage: "Lĩnh vực Điện ảnh & truyền thông",
    author: "Jimmy Jefferson (Wikipedia tiếng Việt)",
    source:
      "https://commons.wikimedia.org/wiki/File:Tr%C6%B0%E1%BB%9Dng_quay_S14_c%E1%BB%A7a_VTV_ph%E1%BB%A5c_v%E1%BB%A5_ch%C6%B0%C6%A1ng_tr%C3%ACnh_%C4%90%C6%B0%E1%BB%9Dng_l%C3%AAn_%C4%91%E1%BB%89nh_Olympia_n%C4%83m_th%E1%BB%A9_15.jpg",
    license: "CC BY-SA 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
  },
  {
    file: "cover-aodai.webp",
    usage: "Lĩnh vực Thiết kế & thời trang",
    author: "Diane Selwyn",
    source: "https://commons.wikimedia.org/wiki/File:3-1-2012_Xuan_Huong_5.JPG",
    license: "CC BY-SA 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
  },
  {
    file: "cover-streetfood.webp",
    usage: "Lĩnh vực Ẩm thực",
    author: "Christophe95",
    source: "https://commons.wikimedia.org/wiki/File:Food_stand_in_Hu%E1%BA%BF.jpg",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  {
    file: "cover-homestay.webp",
    usage: "Lĩnh vực Du lịch cộng đồng",
    author: "Ba Be National Park",
    source: "https://commons.wikimedia.org/wiki/File:Pac_Ngoi_homestay.JPG",
    license: "CC BY-SA 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
  },
  {
    file: "cover-dogs.webp",
    usage: "Chủ đề cứu hộ chó mèo",
    author: "Phan Minh Tuấn",
    source:
      "https://commons.wikimedia.org/wiki/File:Ch%C3%B3_nu%C3%B4i_trong_ch%C3%B9a_V%C3%A2n_H%E1%BB%93,_H%C3%A0_N%E1%BB%99i_001.JPG",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  {
    file: "cover-rice.webp",
    usage: "Chủ đề bếp cơm 0 đồng",
    author: "Phương Huy",
    source:
      "https://commons.wikimedia.org/wiki/File:C%C6%A1m_tr%E1%BA%AFng_trong_m%C3%A2m_c%C3%BAng_%C4%91%C6%B0a_T%E1%BA%BFt_%C4%90inh_D%E1%BA%ADu_2017_t%E1%BA%A1i_%C4%90%C3%B4ng_H%C3%A0_(1).jpg",
    license: "Public domain",
  },
  {
    file: "cover-bicycle.webp",
    usage: "Chủ đề xe đạp đến trường",
    author: "Bùi Thụy Đào Nguyên",
    source:
      "https://commons.wikimedia.org/wiki/File:M%E1%BB%99t_ki%E1%BB%83u_xe_%C4%91%E1%BA%A1p.jpg",
    license: "CC BY-SA 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
  },
];

export default async function ImageCreditsPage() {
  const t = await getT();
  return (
    <main>
      <PageBanner title={t("Nguồn ảnh")} crumbs={[{ href: "/", label: t("Trang chủ") }, { label: t("Nguồn ảnh") }]}>
        <p className="page-banner-lead">
          {t("Ảnh minh họa theo lĩnh vực và chủ đề, không phải ảnh thật của từng dự án. Ảnh đã được cắt và nén lại để hiển thị trên web.")}
        </p>
      </PageBanner>
      <div className="container block-tight">
        <ul className="credit-list">
          {CREDITS.map((credit) => (
            <li key={credit.file}>
              <strong>{credit.file}</strong> — {credit.usage}.
              <br />
              {t("Tác giả:")} {credit.author} · <a href={credit.source} target="_blank" rel="noopener noreferrer">{t("Nguồn Wikimedia Commons")}</a> {t("· Giấy phép:")}{" "}
              {credit.licenseUrl ? (
                <a href={credit.licenseUrl} target="_blank" rel="noopener noreferrer">{credit.license}</a>
              ) : (
                credit.license
              )}
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
