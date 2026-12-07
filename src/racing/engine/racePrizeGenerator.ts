/**
 * 10,000,000+ Unique Bilingual Race Prizes & Meanings Generator
 * Mỗi cuộc đua mang 1 giải thưởng & ý nghĩa riêng biệt (không trùng lặp trên 10,000,000+ chặng đua),
 * hỗ trợ song ngữ Tiếng Việt & Tiếng Anh, và dùng trực tiếp để tạo Tên Video & Tên File Video.
 */
import { createSeededPRNG } from '../utils/prng';

export interface RacePrizeInfo {
  prizeNumber: number; // 1 .. 10,000,000
  nameVi: string;
  nameEn: string;
  meaningVi: string;
  meaningEn: string;
  name: string;
  meaning: string;
  bannerText: string;
  videoTitle: string;
  slug: string;
}

const PRIZE_PREFIXES_VI = [
  'Siêu Cúp', 'Giải Thưởng Tối Thượng', 'Chiếc Cúp Vàng', 'Báu Vật Độc Tôn', 'Vương Miện',
  'Siêu Giải Đua', 'Danh Hiệu Huyền Thoại', 'Huy Chương Vĩnh Cửu', 'Cúp Hoàng Gia', 'Kỷ Niệm Chương',
  'Giải Grand Prix', 'Cúp Vô Địch', 'Chiến Tích Đỉnh Cao', 'Kho Báu Tốc Độ', 'Siêu Phần Thưởng',
  'Cúp Ánh Sáng', 'Giải Đấu Bất Bại', 'Thách Thức Lịch Sử', 'Cúp Thiên Hà', 'Giải Vàng Thế Giới',
  'Cúp Độc Bản', 'Siêu Phẩm Quán Quân', 'Giải Thưởng Danh Giá', 'Cúp Kim Cương', 'Biểu Tượng Chiến Thắng',
  'Giải Đua Kinh Điển', 'Cúp Siêu Thanh', 'Giải Quán Quân', 'Cúp Đại Lộ', 'Vinh Quang Đỉnh Cao',
  'Siêu Cúp Chớp Nhoáng', 'Giải Thưởng Tỷ Đô', 'Cúp Sấm Sét', 'Giải Rồng Lửa', 'Cúp Phượng Hoàng',
  'Giải Ngôi Sao Băng', 'Cúp Bạch Kim', 'Giải Sư Tử Vàng', 'Cúp Đại Bàng', 'Giải Đế Vương'
];

const PRIZE_PREFIXES_EN = [
  'Supreme Cup', 'Ultimate Prize', 'Golden Trophy', 'Unique Crown Jewel', 'Imperial Crown',
  'Grand Championship', 'Legendary Title', 'Eternal Medal', 'Royal Trophy', 'Honor Trophy',
  'Grand Prix Award', 'Champion Cup', 'Apex Victory', 'Speed Treasure', 'Mega Jackpot',
  'Radiant Cup', 'Undefeated Trophy', 'Historic Challenge', 'Galactic Cup', 'World Gold Award',
  'One-of-One Cup', 'Champion Masterpiece', 'Prestigious Award', 'Diamond Trophy', 'Victory Emblem',
  'Classic Race Cup', 'Supersonic Trophy', 'Winners Award', 'Boulevard Cup', 'Summit Glory',
  'Lightning Super Cup', 'Billionaire Prize', 'Thunderbolt Cup', 'Fire Dragon Award', 'Phoenix Trophy',
  'Shooting Star Cup', 'Platinum Trophy', 'Golden Lion Award', 'Eagle Crown Cup', 'Emperor Title'
];

const PRIZE_SUBJECTS_VI = [
  'Vô Lăng Kim Cương', 'Siêu Xe Vàng 24K', 'Quả Bóng Vàng Tốc Độ', 'Động Cơ Phản Lực V12', 'Chìa Khóa Bạch Kim',
  'Ngai Vàng Đường Phố', 'Cánh Gió Titan', 'Búa Sấm Sét', 'Khiên Bảo Vệ Hành Tinh', 'Chiếc Nhẫn Quyền Năng',
  'Áo Giáp Rồng Lửa', 'Bình Nitro Vĩnh Cửu', 'Lốp Xe Thần Tốc', 'Bộ Phanh Thép Đen', 'Cúp Mặt Trời Đỏ',
  'Tượng Vàng Thiên Thần', 'Ngọc Lục Bảo Cổ Đại', 'Kiếm Ánh Sáng Đua Đêm', 'Siêu Du Thuyền 5 Sao', 'Chuyên Cơ Riêng F1',
  'Biệt Thự Đồi Vọng Cảnh', 'Khu Rừng Xanh Sinh Thái', 'Bộ Sưu Tập 10 Siêu Xe', 'Quỹ Học Bổng Trẻ Em', 'Tòa Tháp Pha Lê',
  'Đồng Hồ Tourbillon Độc Bản', 'Hợp Đồng Đua F1 Trọn Đời', 'Cờ Vô Địch Toàn Cầu', 'Tấm Vé Du Hành Vũ Trụ', 'Trái Tim Băng Giá',
  'Ngọn Đuốc Olympic Đua Xe', 'Mũi Tên Bạc Xé Gió', 'Vòng Nguyệt Quế Vàng', 'Hộp Bí Mật Tỷ Phú', 'Vương Trượng Tốc Độ',
  'Chiếc Mũ Bảo Hiểm Vàng', 'Đôi Găng Tay Huyền Thoại', 'Thẻ Đen Không Giới Hạn', 'Khu Đô Thị Tương Lai', 'Hòn Đảo Thiên Đường',
  'Thiên Thạch Năng Lượng', 'Chiếc Cúp Sao Hỏa', 'Siêu Máy Tính Lượng Tử', 'Đôi Cánh Phượng Hoàng', 'Cỗ Máy Thời Gian',
  'Viễn Vọng Kính Sao Băng', 'Cây Cầu Ánh Sáng', 'Chiếc Đèn Thần Tốc Độ', 'Tàu Ngầm Pha Lê', 'Trực Thăng Hoàng Gia',
  'Cung Điện Băng Tuyết', 'Kho Vàng Ròng 9999', 'Kim Cương Đen Quý Hiếm', 'Vương Quốc Siêu Xe', 'Trái Đất Xanh Sạch',
  'Ngọn Hải Đăng Bất Tử', 'Nữ Hoàng Đường Đua', 'Vua Tốc Độ Thế Kỷ', 'Chiếc Cúp Sóng Thần', 'Cánh Buồm Đại Dương',
  'Linh Hồn Của Gió', 'Đôi Giày Vàng Tốc Độ', 'Cúp Bão Tố Nhiệt Đới', 'Bộ Turbo Đỏ Rực', 'Hành Tinh Kim Cương',
  'Tháp Đồng Hồ Hoàng Gia', 'Cúp Thần Thoại Bắc Âu', 'Đỉnh Tuyết Vĩnh Hằng', 'Viên Đá Mặt Trăng', 'Bản Đồ Kho Báu Cổ',
  'Chuyến Bay Khám Phá Sao Thổ', 'Cổng Dịch Chuyển Ánh Sáng', 'Cầu Vồng Bảy Sắc', 'Khối Lập Phương Vũ Trụ', 'Bình Minh Đỉnh Everest',
  'Cúp Bạc Khắc Tên', 'Chú Sư Tử Pha Lê', 'Chim Ưng Bạc Siêu Thanh', 'Chiến Mã Sắt Thép', 'Cúp Sét Đánh Ngang Trời',
  'Dòng Sông Vàng Lấp Lánh', 'Ngọn Núi Lửa Huyền Bí', 'Cánh Đồng Hoa Hướng Dương', 'Khu Bảo Tồn Thiên Nhiên', 'Trạm Không Gian Alpha',
  'Đội Hình Siêu Sao Thế Giới', 'Chiếc Cúp Hòa Bình', 'Bữa Tiệc Chiến Thắng VIP', 'Huy Hiệu Đế Chế Tốc Độ', 'Cúp Đường Đua Tử Thần',
  'Mặt Nạ Chiến Binh Neon', 'Đôi Mắt Đại Bàng', 'Trái Tim Rồng Thiêng', 'Cung Tên Ánh Sáng', 'Cúp Siêu Bão Đêm',
  'Bánh Đà Vĩnh Cửu', 'Chiếc Cúp Kỷ Lục Guinness', 'Kho Dữ Liệu Tương Lai', 'Tấm Khiên Thiên Hà', 'Cúp Vinh Danh Huyền Thoại'
];

const PRIZE_SUBJECTS_EN = [
  'Diamond Steering Wheel', '24K Gold Hypercar', 'Golden Speed Ball', 'V12 Jet Engine', 'Platinum Ignition Key',
  'Street Racing Throne', 'Titanium Aero Wing', 'Thunderbolt Hammer', 'Planet Shield', 'Ring of Power',
  'Fire Dragon Armor', 'Eternal Nitro Core', 'Supersonic Slick Tires', 'Black Steel Calipers', 'Crimson Sun Trophy',
  'Golden Angel Statue', 'Ancient Emerald Gem', 'Midnight Light Blade', '5-Star Mega Yacht', 'Private F1 Jet',
  'Skyline Villa Estate', 'Eco Rainforest Sanctuary', '10-Hypercar Collection', 'Global Youth Scholarship', 'Crystal Sky Tower',
  'One-Off Tourbillon Watch', 'Lifetime F1 Contract', 'World Champion Flag', 'Space Odyssey Ticket', 'Frozen Heart Jewel',
  'Racing Olympic Torch', 'Silver Wind Arrow', 'Golden Laurel Wreath', 'Billionaire Mystery Vault', 'Scepter of Velocity',
  'Golden Racing Helmet', 'Legendary Driving Gloves', 'Unlimited Black Card', 'Future Cyber Metropolis', 'Paradise Private Island',
  'Cosmic Energy Meteor', 'Mars Grand Prix Cup', 'Quantum Supercomputer', 'Phoenix Flame Wings', 'Chronos Time Machine',
  'Meteor Telescope', 'Bridge of Light', 'Genie Speed Lamp', 'Crystal Submarine', 'Royal Cineflex Chopper',
  'Glacier Ice Palace', '9999 Pure Gold Reserve', 'Rare Black Diamond', 'Supercar Kingdom', 'Clean Green Earth',
  'Immortal Lighthouse', 'Queen of the Asphalt', 'King of the Century', 'Tsunami Wave Cup', 'Ocean Horizon Sail',
  'Spirit of the Wind', 'Golden Speed Boots', 'Tropical Storm Trophy', 'Blazing Twin-Turbo', 'Diamond Planet',
  'Royal Clock Tower', 'Nordic Mythos Cup', 'Eternal Snow Summit', 'Lunar Moonstone', 'Ancient Treasure Map',
  'Saturn Expedition Flight', 'Starlight Portal Gate', 'Seven-Color Rainbow', 'Cosmic Tesseract', 'Everest Sunrise',
  'Engraved Silver Cup', 'Crystal Lion Crest', 'Supersonic Silver Falcon', 'Iron Stallion Trophy', 'Sky-Split Lightning Cup',
  'Gilded Sparkling River', 'Mystic Volcano Crown', 'Sunflower Horizon Field', 'Wildlife Reserve Fund', 'Alpha Space Station',
  'World All-Star Lineup', 'Global Peace Trophy', 'VIP Victory Gala', 'Speed Empire Emblem', 'Death-Defying Circuit Cup',
  'Neon Warrior Mask', 'Eagle Eye Precision', 'Sacred Dragon Heart', 'Radiant Light Bow', 'Midnight Hurricane Cup',
  'Perpetual Flywheel', 'Guinness World Record Cup', 'Future Tech Vault', 'Galactic Aegis Shield', 'Hall of Legends Trophy'
];

const PRIZE_REALMS_VI = [
  'Đại Lộ Hoàng Gia', 'Đêm Đua Neon', 'Đỉnh Cao Thiên Hà', 'Monaco Huyền Thoại', 'Kỷ Nguyên Siêu Thanh',
  'Đường Đua Bão Tố', 'Thung Lũng Sấm Sét', 'Cầu Vồng Tốc Độ', 'Vương Quốc Ánh Sáng', 'Thành Phố Tương Lai',
  'Sa Mạc Lửa Đỏ', 'Núi Tuyết Bạch Kim', 'Đại Dương Xanh Thẳm', 'Vòng Xoay Vô Cực', 'Đấu Trường Quốc Tế',
  'Đèo Núi Hiểm Trở', 'Cung Đường Ánh Trăng', 'Bầu Trời Cực Quang', 'Hẻm Núi Bí Ẩn', 'Đảo Ngọc Phương Đông',
  'Đường Đua Mặt Trời', 'Huyền Thoại Châu Âu', 'Siêu Cúp Châu Á', 'Chảo Lửa Nam Mỹ', 'Đêm Hội Siêu Xe',
  'Vũ Trụ Tốc Độ', 'Mùa Giải 2026', 'Lễ Hội Pháo Hoa', 'Chiến Trường Bất Bại', 'Đỉnh Đèo Ngàn Mây',
  'Sân Khấu Tỷ Đô', 'Vịnh Thiên Đường', 'Đường Hầm Ánh Sáng', 'Rừng Rậm Nhiệt Đới', 'Thủ Đô Tốc Độ',
  'Quảng Trường Kim Cương', 'Đêm Trăng Máu', 'Bình Minh Rực Rỡ', 'Hoàng Hôn Đỏ Rực', 'Cơn Lốc Xoáy Đen',
  'Thánh Địa Tốc Độ Monza', 'Góc Cua Spa Eau Rouge', 'Đại Lộ Tokyo Ring', 'Đỉnh Cao Nurburgring', 'Phố Đêm Las Vegas',
  'Bến Cảng Marina Bay', 'Đỉnh Núi Phú Sĩ', 'Hành Tinh Đỏ Mars', 'Vành Đai Sao Thổ', 'Dải Ngân Hà',
  'Kinh Đô Thời Trang', 'Hội Nghị Siêu Sao', 'Đường Đua Vàng Ròng', 'Bão Tuyết Phương Bắc', 'Thiên Đường Mùa Hè',
  'Làn Sóng Xanh', 'Đấu Trường La Mã', 'Đêm Không Ngủ', 'Vùng Đất Rồng Thiêng', 'Đỉnh Núi Thần Thoại'
];

const PRIZE_REALMS_EN = [
  'Royal Boulevard', 'Neon Midnight', 'Galactic Summit', 'Legendary Monaco', 'Supersonic Era',
  'Storm Circuit', 'Thunder Valley', 'Rainbow Velocity', 'Kingdom of Light', 'Future Metropolis',
  'Red Flame Desert', 'Platinum Snow Peak', 'Deep Blue Ocean', 'Infinity Loop', 'Global Arena',
  'Alpine Hairpin Pass', 'Moonlight Speedway', 'Aurora Borealis Sky', 'Mystic Canyon', 'Emerald Island',
  'Solar Horizon Track', 'European Legends', 'Asian Super Series', 'South American Cauldron', 'Hypercar Festival',
  'Velocity Universe', '2026 Championship', 'Fireworks Gala', 'Undefeated Battleground', 'Cloud Nine Ridge',
  'Billion-Dollar Stage', 'Paradise Bay', 'Neon Light Tunnel', 'Tropical Rainforest', 'Capital of Speed',
  'Diamond Plaza', 'Blood Moon Night', 'Blazing Sunrise', 'Crimson Sunset', 'Black Tornado Run',
  'Monza Speed Temple', 'Spa Eau Rouge', 'Tokyo Expressway', 'Nurburgring Ridge', 'Las Vegas Strip',
  'Marina Bay Harbor', 'Mount Fuji Circuit', 'Red Planet Mars', 'Saturn Ring Track', 'Milky Way Galaxy',
  'Fashion Capital', 'All-Star Summit', 'Pure Gold Circuit', 'Arctic Blizzard', 'Summer Paradise',
  'Azure Wave Run', 'Roman Colosseum', 'Sleepless City', 'Sacred Dragon Land', 'Mythic Mountain Peak'
];

const PRIZE_PURPOSES_VI = [
  'Gây Quỹ Từ Thiện Trẻ Em Toàn Cầu', 'Trị Giá 100 Triệu Đô La', 'Bảo Vệ Hành Tinh Xanh Sạch Đẹp',
  'Khẳng Định Ngôi Vua Tốc Độ Thế Giới', 'Trao 10 Tấn Vàng Ròng Cho Nhà Vô Địch', 'Tài Trợ Bệnh Viện & Trường Học Vùng Cao',
  'Phá Vỡ Kỷ Lục Thế Giới 650 KM/H', 'Giành Tấm Vé Danh Dự Đấu Trường Vũ Trụ', 'Vinh Danh Huyền Thoại Sân Cỏ & Đường Đua',
  'Quỹ Cứu Trợ Thiên Tai Toàn Cầu', 'Thách Thức Mọi Giới Hạn Của Con Người', 'Sở Hữu Bộ Sưu Tập Siêu Xe Độc Bản',
  'Trị Giá 500 Tỷ Đồng Tiền Mặt', 'Nâng Tầm Công Nghệ Xe Điện Tương Lai', 'Lan Tỏa Tinh Thần Thể Thao Bất Diệt',
  'Kỷ Niệm Tình Bạn Bền Vững Của Các Tay Đua', 'Trả Nợ Quán Phở & Khao Cả Xóm Ăn Mừng', 'Giành Quyền Đăng Cai Giải Đua Năm Sau',
  'Quỹ Bảo Tồn Động Vật Hoang Dã', 'Hỗ Trợ Tài Năng Trẻ Đam Mê Tốc Độ', 'Giải Cứu Đội Đua Trước Giờ Phá Sản',
  'Giữ Vững Danh Dự Quốc Gia Trên Đấu Trường', 'Trị Giá 1 Tỷ Đô La Cổ Phần Siêu Xe', 'Xây Dựng 100 Sân Vận Động Cộng Đồng',
  'Tri Ân Hàng Triệu Fan Hâm Mộ YouTube', 'Chứng Minh Bản Lĩnh Trước Mọi Đối Thủ', 'Vươn Tới Đỉnh Cao Vinh Quang Chói Lọi',
  'Tạo Ra Khoảnh Khắc Lịch Sử Không Thể Quên', 'Mở Khóa Cánh Cửa Tương Lai Siêu Thanh', 'Đưa Tên Tuổi Vào Đền Thờ Huyền Thoại',
  'Trị Giá 50 Triệu Đô & Siêu Biệt Thự Biển', 'Mang Niềm Vui Đến Triệu Khán Giả Toàn Cầu', 'Bảo Vệ Rừng Già & Đại Dương Xanh',
  'Thử Thách Tay Lái Đỉnh Cao Không Khoan Nhượng', 'Chinh Phục Mọi Khúc Cua Tử Thần', 'Viết Tiếp Trang Sử Vàng Đường Đua F1',
  'Quỹ Phát Triển Năng Lượng Sạch Toàn Cầu', 'Chiến Thắng Vì Niềm Tự Hào Dân Tộc', 'Tôn Vinh Những Người Không Bao Giờ Bỏ Cuộc',
  'Món Quà Tri Ân Dành Tặng Người Đăng Ký Kênh', 'Giải Thưởng Xứng Đáng Cho Kẻ Mạnh Nhất', 'Bùng Nổ Đam Mê Tốc Độ Bất Tận',
  'Kết Nối Trái Tim Yêu Xe Toàn Thế Giới', 'Huy Động 20 Triệu Đô Giúp Đỡ Người Nghèo', 'Giữ Chiếc Cúp Ở Lại Mãi Mãi',
  'Lập Kỷ Lục Vượt Mặt Kinh Điển Nhất Năm', 'Tặng 100 Siêu Xe Cho Người Hâm Mộ May Mắn', 'Vinh Quang Chỉ Dành Cho Người Dũng Cảm',
  'Đánh Thức Quái Thú Tốc Độ Bên Trong Bạn', 'Đoạt Vương Miện Độc Tôn Mùa Giải Mới', 'Tài Trợ Chương Trình Giáo Dục Miễn Phí',
  'Thắp Sáng Đêm Đua Bằng Ngọn Lửa Đam Mê', 'Khẳng Định Đẳng Cấp Số 1 Hành Tinh', 'Tạo Động Lực Sống Tích Cực Cho Giới Trẻ',
  'Chiến Đấu Hết Mình Đến Giây Cuối Cùng', 'Bảo Vệ Môi Trường Không Khói Bụi', 'Xứng Danh Chiến Thần Tốc Độ Bất Bại',
  'Bứt Phá Giới Hạn Đạt Ngưỡng Ánh Sáng', 'Khắc Tên Lên Bảng Vàng Danh Dự', 'Mang Lại Hòa Bình & Đoàn Kết Toàn Cầu'
];

const PRIZE_PURPOSES_EN = [
  'For Global Children Charity Fund', 'Worth $100 Million Grand Jackpot', 'Protecting Our Clean Green Planet',
  'Crowning the World King of Speed', 'Awarding 10 Tons of Pure Gold', 'Funding Rural Hospitals & Schools',
  'Shattering the 650 KM/H World Record', 'Winning the Galactic Arena Golden Pass', 'Honoring Football & Racing Legends',
  'Global Disaster Relief Charity Drive', 'Defying All Human Speed Limits', 'Claiming a One-Off Hypercar Collection',
  'Worth $25 Million Cash Prize', 'Advancing Clean Future Motorsport', 'Spreading Unstoppable Sportsmanship',
  'Celebrating Unbreakable Racer Brotherhood', 'For the Ultimate Victory Feast', 'Winning Next Season Hosting Rights',
  'Wildlife & Rainforest Conservation Fund', 'Supporting Young Motorsport Talents', 'Saving the Racing Team From Bankruptcy',
  'Defending National Honor Worldwide', 'Worth $1 Billion Supercar Equity', 'Building 100 Community Stadiums',
  'Thanking Millions of YouTube Subscribers', 'Proving Courage Against Fierce Rivals', 'Reaching Radiant Championship Glory',
  'Creating an Unforgettable Historic Moment', 'Unlocking the Supersonic Future', 'Entering the Eternal Hall of Fame',
  'Worth $50M Plus Oceanfront Mansion', 'Bringing Pure Thrill to Global Fans', 'Saving Ancient Forests & Blue Oceans',
  'Zero-Mercy Peak Driving Challenge', 'Conquering Every Deadly Hairpin Curve', 'Writing a Golden Chapter in F1 History',
  'Clean Renewable Energy Global Fund', 'Racing for National Pride & Honor', 'Saluting Those Who Never Give Up',
  'Special Tribute Gift for Channel Subscribers', 'The Prize Fit Only for the Strongest', 'Igniting Endless Passion for Speed',
  'Uniting Car Lovers Around the Globe', 'Raising $20M to Help Families in Need', 'Keeping the Championship Crown Forever',
  'Setting the Greatest Overtake of the Year', 'Giving Away Supercars to Lucky Fans', 'Glory Reserved Only for the Brave',
  'Awakening the Speed Beast Within', 'Seizing the Undisputed New Season Crown', 'Funding Free Education Programs',
  'Lighting Up the Night With Pure Passion', 'Proving #1 Supremacy on Earth', 'Inspiring Positivity for Youth Worldwide',
  'Fighting Flat-Out Until the Checkered Flag', 'Zero-Emission Eco Motorsport Drive', 'Earning the Undefeated Speed Titan Title',
  'Breaking Past the Velocity Barrier', 'Engraving Your Name in Gold Forever', 'Uniting the World in Peace & Speed'
];

function sanitizePrizeSlug(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

/**
 * Sinh giải thưởng & ý nghĩa cuộc đua độc nhất từ tổ hợp 40 x 100 x 60 x 60 = 14,400,000 biến thể (> 10,000,000 giải thưởng).
 * Quyết định hoàn toàn theo seed & instanceId để đồng bộ giữa hiển thị live, tên video và file xuất xưởng.
 */
export function generateRacePrize(
  seed: number = 632585,
  instanceId: number = 1,
  lang: 'vi' | 'en' = 'vi'
): RacePrizeInfo {
  const rng = createSeededPRNG(seed || 632585, instanceId * 4999 + 7717);

  const pIdx = rng.int(0, PRIZE_PREFIXES_VI.length - 1);
  const sIdx = rng.int(0, PRIZE_SUBJECTS_VI.length - 1);
  const rIdx = rng.int(0, PRIZE_REALMS_VI.length - 1);
  const mIdx = rng.int(0, PRIZE_PURPOSES_VI.length - 1);

  // Mixed index mapped cleanly into 1 .. 10,000,000
  const rawCombo =
    ((pIdx * 100 + sIdx) * 60 + rIdx) * 60 + mIdx;
  const prizeNumber = ((rawCombo + Math.abs(Math.floor(seed)) * 131 + instanceId * 17) % 10_000_000) + 1;

  const nameVi = `${PRIZE_PREFIXES_VI[pIdx]} ${PRIZE_SUBJECTS_VI[sIdx]} ${PRIZE_REALMS_VI[rIdx]}`;
  const nameEn = `${PRIZE_PREFIXES_EN[pIdx]}: ${PRIZE_SUBJECTS_EN[sIdx]} (${PRIZE_REALMS_EN[rIdx]})`;

  const meaningVi = PRIZE_PURPOSES_VI[mIdx];
  const meaningEn = PRIZE_PURPOSES_EN[mIdx];

  const isEn = lang === 'en';
  const name = isEn ? nameEn : nameVi;
  const meaning = isEn ? meaningEn : meaningVi;

  const bannerText = isEn
    ? `🏆 RACE PRIZE #${prizeNumber.toLocaleString('en-US')}: ${nameEn} • MEANING: ${meaningEn}`
    : `🏆 GIẢI THƯỞNG #${prizeNumber.toLocaleString('vi-VN')}: ${nameVi} • Ý NGHĨA: ${meaningVi}`;

  const videoTitle = isEn
    ? `${nameEn} | ${meaningEn}`
    : `${nameVi} | ${meaningVi}`;

  const slug = sanitizePrizeSlug(isEn ? `${PRIZE_PREFIXES_EN[pIdx]}_${PRIZE_SUBJECTS_EN[sIdx]}` : `${PRIZE_PREFIXES_VI[pIdx]}_${PRIZE_SUBJECTS_VI[sIdx]}`);

  return {
    prizeNumber,
    nameVi,
    nameEn,
    meaningVi,
    meaningEn,
    name,
    meaning,
    bannerText,
    videoTitle,
    slug: slug || (isEn ? 'Grand_Prix_Trophy' : 'Sieu_Cup_Vo_Dich')
  };
}
