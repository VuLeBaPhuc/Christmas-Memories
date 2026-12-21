export type AlbumCategory = 'all' | 'gathering' | 'winter' | 'lights' | 'gifts';

export const MAX_PHOTOS_PER_PAGE = 2;

export interface AlbumPhoto {
  id: string;
  title: string;
  category: Exclude<AlbumCategory, 'all'>;
  categoryLabel: string;
  dateLabel: string;
  location: string;
  imageUrl: string;
  wishHeading: string;
  wishMessage: string;
  sender: string;
  tiltDeg: number;
  pageIndex: number;
  posX: number;
  posY: number;
  storagePath?: string;
  isCustom?: boolean;
  authorUid?: string;
  authorName?: string;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export const ALBUM_CATEGORIES: { id: AlbumCategory; label: string }[] = [
  { id: 'all', label: 'Tất cả' },
  { id: 'gathering', label: 'Sum vầy' },
  { id: 'winter', label: 'Đêm đông' },
  { id: 'lights', label: 'Ánh đèn' },
  { id: 'gifts', label: 'Quà tặng' },
];

const DEFAULT_SLOTS = [
  { pageIndex: 0, posX: 7, posY: 7 },
  { pageIndex: 0, posX: 43, posY: 45 },
  { pageIndex: 1, posX: 41, posY: 9 },
  { pageIndex: 1, posX: 9, posY: 46 },
  { pageIndex: 2, posX: 12, posY: 14 },
  { pageIndex: 3, posX: 32, posY: 22 },
];

export function normalizeAlbumPhotos(items: Partial<AlbumPhoto>[]): AlbumPhoto[] {
  return items.map((item, idx) => {
    const slot = DEFAULT_SLOTS[idx % DEFAULT_SLOTS.length];
    const fallbackPage = idx < DEFAULT_SLOTS.length ? slot.pageIndex : Math.floor(idx / 2);
    return {
      id: item.id || `photo-${idx}`,
      title: item.title || 'Kỷ niệm Giáng sinh',
      category: item.category || 'gathering',
      categoryLabel: item.categoryLabel || 'Kỷ niệm',
      dateLabel: item.dateLabel || '24 Tháng 12',
      location: item.location || 'Mùa đông',
      imageUrl: item.imageUrl || '/src/assets/images/xmas_tree_hearth_1795754633723.jpg',
      wishHeading: item.wishHeading || 'Chúc Giáng sinh an lành',
      wishMessage: item.wishMessage || '',
      sender: typeof item.sender === 'string' ? item.sender : '',
      tiltDeg: typeof item.tiltDeg === 'number' ? item.tiltDeg : -2.2,
      pageIndex: typeof item.pageIndex === 'number' ? item.pageIndex : fallbackPage,
      posX: typeof item.posX === 'number' ? item.posX : (idx % 2 === 0 ? 10 : 42),
      posY: typeof item.posY === 'number' ? item.posY : (idx % 3 === 0 ? 10 : 42),
      storagePath: typeof item.storagePath === 'string' ? item.storagePath : undefined,
      isCustom: item.isCustom,
      authorUid: typeof item.authorUid === 'string' ? item.authorUid : undefined,
      authorName: typeof item.authorName === 'string' ? item.authorName : undefined,
      createdAtMs: typeof item.createdAtMs === 'number' ? item.createdAtMs : undefined,
      updatedAtMs: typeof item.updatedAtMs === 'number' ? item.updatedAtMs : undefined,
    };
  });
}

export const INITIAL_ALBUM_PHOTOS: AlbumPhoto[] = [
  {
    id: 'memory-tree-hearth',
    title: 'Ánh Đèn Bên Lò Sưởi',
    category: 'lights',
    categoryLabel: 'Ánh đèn',
    dateLabel: '24 Tháng 12',
    location: 'Phòng khách ấm áp',
    imageUrl: '/src/assets/images/xmas_tree_hearth_1795754633723.jpg',
    wishHeading: 'Gửi những bình yên lấp lánh nhất',
    wishMessage:
      'Mong rằng mùa Giáng sinh này sẽ thắp lên trong tim bạn một ngọn lửa nhỏ thật ấm. Dù ngoài kia gió đông có lạnh đến đâu, chỉ cần trở về nhà vẫn luôn có ánh đèn vàng dịu dàng, có tiếng cười giòn tan và những người thương yêu đang chờ đợi.',
    sender: 'Thân chúc từ Gia đình',
    tiltDeg: -3.2,
    pageIndex: 0,
    posX: 7,
    posY: 7,
  },
  {
    id: 'memory-cocoa-window',
    title: 'Tách Ca Cao Bên Khung Cửa Tuyết',
    category: 'winter',
    categoryLabel: 'Đêm đông',
    dateLabel: '23 Tháng 12',
    location: 'Góc cửa sổ mùa đông',
    imageUrl: '/src/assets/images/xmas_cocoa_window_1795754634424.jpg',
    wishHeading: 'Chúc bạn một mùa đông dịu dàng',
    wishMessage:
      'Cuộc sống đôi khi vội vã như những bông tuyết rơi ngoài ô cửa. Chúc bạn luôn giữ được cho riêng mình một khoảng lặng bình yên, một tách ca cao nóng thơm hương quế và đủ sự an nhiên để mỉm cười trước mọi đổi thay của năm mới sắp sang.',
    sender: 'Người bạn phương xa',
    tiltDeg: 2.8,
    pageIndex: 0,
    posX: 43,
    posY: 45,
  },
  {
    id: 'memory-dinner-table',
    title: 'Bữa Tối Đêm Vọng Giáng Sinh',
    category: 'gathering',
    categoryLabel: 'Sum vầy',
    dateLabel: '24 Tháng 12',
    location: 'Bàn ăn đoàn viên',
    imageUrl: '/src/assets/images/xmas_dinner_table_1795754635208.jpg',
    wishHeading: 'Hạnh phúc nằm ở phút giây sum vầy',
    wishMessage:
      'Món quà quý giá nhất của đêm Noel không nằm trong những chiếc hộp gói giấy đẹp đẽ, mà nằm ở khoảnh khắc ta ngồi lại bên nhau dưới ánh nến lung linh. Chúc bạn và những người thân yêu luôn dồi dào sức khỏe, trọn vẹn niềm vui và mãi gắn kết.',
    sender: 'Với tất cả yêu thương',
    tiltDeg: 3.1,
    pageIndex: 1,
    posX: 41,
    posY: 9,
  },
  {
    id: 'memory-snowy-street',
    title: 'Phố Nhỏ Trong Đêm Tuyết Rơi',
    category: 'winter',
    categoryLabel: 'Đêm đông',
    dateLabel: '21 Tháng 12',
    location: 'Con phố lát đá cổ',
    imageUrl: '/src/assets/images/xmas_snowy_street_1795754634815.jpg',
    wishHeading: 'Vững bước trên mọi nẻo đường',
    wishMessage:
      'Chúc những bước chân của bạn trong mùa lễ hội và suốt năm mới phía trước luôn gặp được những ô cửa sáng đèn ấm áp, những người đồng hành chân thành và thật nhiều điều tử tế bất ngờ ở mỗi góc phố đi qua.',
    sender: 'Lời chúc bình an',
    tiltDeg: -2.6,
    pageIndex: 1,
    posX: 9,
    posY: 46,
  },
  {
    id: 'memory-gift-wrapping',
    title: 'Những Gói Quà Nhỏ Gửi Trao',
    category: 'gifts',
    categoryLabel: 'Quà tặng',
    dateLabel: '22 Tháng 12',
    location: 'Bàn gỗ thủ công',
    imageUrl: '/src/assets/images/xmas_gift_wrapping_1795754635713.jpg',
    wishHeading: 'Mỗi món quà là một lời cảm ơn',
    wishMessage:
      'Cảm ơn bạn vì đã luôn hiện diện, lắng nghe và sẻ chia suốt một năm vừa qua. Chúc bạn nhận được thật nhiều niềm vui nhỏ bé nhưng ngọt ngào, và mọi ước nguyện thầm kín đêm Giáng sinh đều sớm hóa thành hiện thực.',
    sender: 'Gửi người trân quý',
    tiltDeg: -2.9,
    pageIndex: 2,
    posX: 14,
    posY: 16,
  },
  {
    id: 'memory-morning-wreath',
    title: 'Vòng Nguyệt Quế Đón Bình Minh',
    category: 'lights',
    categoryLabel: 'Ánh đèn',
    dateLabel: '25 Tháng 12',
    location: 'Hiên nhà phủ sương',
    imageUrl: '/src/assets/images/xmas_morning_wreath_1795754636403.jpg',
    wishHeading: 'Khởi đầu mới tràn đầy hy vọng',
    wishMessage:
      'Sáng sớm ngày Giáng sinh mở cửa ra, thấy sắc xanh của lá thông và sắc đỏ của quả tầm xuân như lời nhắc về sức sống bền bỉ. Chúc bạn một mùa lễ rạng rỡ, tâm hồn luôn tươi mới và ngập tràn năng lượng tích cực.',
    sender: 'Giáng sinh an lành',
    tiltDeg: 2.4,
    pageIndex: 3,
    posX: 30,
    posY: 22,
  },
];
