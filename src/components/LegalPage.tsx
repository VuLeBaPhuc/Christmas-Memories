import { useEffect } from 'react';
import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react';
import { BackgroundLayer } from './BackgroundLayer';
import { WebFrameDecor } from './WebFrameDecor';

export type LegalPageType = 'privacy' | 'terms';

interface LegalPageProps {
  type: LegalPageType;
  onBack: () => void;
  onNavigate: (next: LegalPageType) => void;
}

const CONTACT_EMAIL = 'phucba2007@gmail.com';
const LAST_UPDATED_LABEL = '19/12/2026';

export function LegalPage({ type, onBack, onNavigate }: LegalPageProps) {
  const isPrivacy = type === 'privacy';

  useEffect(() => {
    const prevTitle = document.title;
    document.title = isPrivacy
      ? 'Chính sách bảo mật (Privacy Policy) — Ký Ức Giáng Sinh'
      : 'Điều khoản dịch vụ (Terms of Service) — Ký Ức Giáng Sinh';
    return () => {
      document.title = prevTitle;
    };
  }, [isPrivacy]);

  return (
    <div className="fixed inset-0 z-20 overflow-y-auto overflow-x-hidden overscroll-contain">
      <div className="relative isolate min-h-full flex flex-col text-[#1F1A17] px-6 sm:px-10 md:px-14 py-5 sm:py-7">
        <BackgroundLayer />
        <WebFrameDecor />

        {/* Clean Single-Line Header */}
        <header className="relative z-20 mx-auto w-full max-w-4xl px-2 md:px-4 py-4 flex items-center justify-between gap-4 border-b border-[#1F1A17]/10">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onBack();
            }}
            className="inline-flex items-center font-serif text-xl font-semibold tracking-tight text-[#1F1A17] whitespace-nowrap shrink-0 hover:text-[#991B1B] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C1C] rounded"
          >
            <span>Ký Ức Giáng Sinh</span>
          </a>

          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onBack();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#8F7756]/35 bg-white/80 px-3 py-2 text-xs font-medium text-[#544639] hover:bg-white hover:text-[#1F1A17] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C1C]"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-[#991B1B]" aria-hidden="true" />
            <span>Quay lại Photobook</span>
          </a>
        </header>

        {/* Main Document Paper */}
        <main className="relative z-20 flex-1 mx-auto w-full max-w-4xl px-2 md:px-4 py-8 sm:py-10">
          <nav
            aria-label="Chuyển đổi tài liệu pháp lý"
            className="mb-6 flex flex-wrap items-center gap-5 border-b border-[#1F1A17]/10 text-xs font-medium"
          >
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('privacy');
              }}
              aria-current={isPrivacy ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 pb-2.5 border-b-2 transition-colors ${
                isPrivacy
                  ? 'border-[#991B1B] text-[#991B1B]'
                  : 'border-transparent text-[#5C5147] hover:text-[#1F1A17]'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Chính sách bảo mật (Privacy Policy)</span>
            </a>

            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('terms');
              }}
              aria-current={!isPrivacy ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 pb-2.5 border-b-2 transition-colors ${
                !isPrivacy
                  ? 'border-[#991B1B] text-[#991B1B]'
                  : 'border-transparent text-[#5C5147] hover:text-[#1F1A17]'
              }`}
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Điều khoản dịch vụ (Terms of Service)</span>
            </a>
          </nav>

          <article className="rounded-2xl border border-[#D8CBB4] bg-[#FDF9F1] p-6 sm:p-10 shadow-[0_18px_40px_-20px_rgba(45,32,16,0.28)]">
            {isPrivacy ? (
              <div className="space-y-7 text-sm leading-relaxed text-[#352E28]">
                <header className="border-b border-[#D8CBB4]/80 pb-5">
                  <p className="text-xs font-semibold tracking-wide text-[#991B1B]">
                    Privacy Policy · Ký Ức Giáng Sinh
                  </p>
                  <h1 className="mt-1.5 font-serif text-2xl sm:text-3xl font-semibold text-[#1F1A17]">
                    Chính sách bảo mật
                  </h1>
                  <p className="mt-2 text-xs text-[#6B5D52]">
                    Cập nhật lần cuối: {LAST_UPDATED_LABEL}
                  </p>
                </header>

                <section className="space-y-2.5">
                  <h2 className="font-serif text-lg font-semibold text-[#1F1A17]">
                    1. Giới thiệu
                  </h2>
                  <p>
                    <strong>Ký Ức Giáng Sinh</strong> là ứng dụng web photobook cộng tác cho phép
                    mọi người mở trang xem album, tải ảnh kỷ niệm, kéo thả sắp xếp và viết văn bản
                    trực tiếp theo thời gian thực mà không cần tạo tài khoản hay đăng nhập. Chính
                    sách bảo mật này mô tả cách chúng tôi thu thập, sử dụng, lưu trữ và bảo vệ dữ
                    liệu khi bạn sử dụng ứng dụng.
                  </p>
                </section>

                <section className="space-y-2.5">
                  <h2 className="font-serif text-lg font-semibold text-[#1F1A17]">
                    2. Thông tin chúng tôi thu thập
                  </h2>
                  <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                      <strong>Nội dung bạn đóng góp vào album chung:</strong> Các bức ảnh bạn tải
                      lên, văn bản trên từng trang sách và vị trí sắp xếp khung ảnh. Ứng dụng không
                      yêu cầu tên thật, email, mật khẩu hay đăng nhập Google để sử dụng.
                    </li>
                    <li>
                      <strong>Mã khách cục bộ và dữ liệu cộng tác thời gian thực:</strong> Trình
                      duyệt tự tạo một mã khách ẩn danh (ví dụ <em>Khách #1234</em>) chỉ dùng để
                      hiển thị màu con trỏ tạm thời khi nhiều người cùng gõ văn bản qua Supabase
                      Realtime.
                    </li>
                    <li>
                      <strong>Dữ liệu trình duyệt cục bộ (localStorage):</strong> Lưu cờ trạng thái
                      đã xem hộp thoại hướng dẫn và mã khách ẩn danh nói trên ngay trên thiết bị
                      của bạn.
                    </li>
                  </ul>
                </section>

                <section className="space-y-2.5">
                  <h2 className="font-serif text-lg font-semibold text-[#1F1A17]">
                    3. Mục đích sử dụng thông tin
                  </h2>
                  <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                      Lưu trữ và đồng bộ tức thời ảnh, vị trí khung ảnh và văn bản cộng tác trên
                      album chung cho mọi người cùng xem và chỉnh sửa.
                    </li>
                    <li>
                      Hiển thị trạng thái cộng tác trực tiếp (vị trí con trỏ khi có người đang gõ
                      trên cùng một trang) để tránh giẫm đạp nội dung.
                    </li>
                    <li>
                      Ghi nhận nhật ký chỉnh sửa cơ bản trong album để hỗ trợ kiểm tra và khôi phục
                      khi xảy ra sự cố.
                    </li>
                  </ul>
                  <p>
                    Chúng tôi <strong>không</strong> bán, cho thuê hoặc chia sẻ dữ liệu của bạn cho
                    bên thứ ba phục vụ mục đích quảng cáo hay tiếp thị.
                  </p>
                </section>

                <section className="space-y-2.5">
                  <h2 className="font-serif text-lg font-semibold text-[#1F1A17]">
                    4. Lưu trữ và bảo mật dữ liệu
                  </h2>
                  <p>
                    Dữ liệu ứng dụng được lưu trữ trên hạ tầng <strong>Supabase</strong> (cơ sở dữ
                    liệu PostgreSQL với quy tắc giới hạn trong phạm vi album chung{' '}
                    <code className="rounded bg-[#EFE6D6] px-1 py-0.5 text-xs">shared</code> và kho
                    tệp Supabase Storage). Ảnh tải lên được lưu trong thư mục{' '}
                    <code className="rounded bg-[#EFE6D6] px-1 py-0.5 text-xs">
                      photobook-images/public/
                    </code>{' '}
                    (giới hạn định dạng hình ảnh và dung lượng mỗi tệp) để hiển thị công khai trên
                    các trang photobook. Do đó, vui lòng không tải lên ảnh chứa thông tin nhạy cảm
                    hoặc riêng tư tuyệt đối.
                  </p>
                </section>

                <section className="space-y-2.5">
                  <h2 className="font-serif text-lg font-semibold text-[#1F1A17]">
                    5. Dịch vụ bên thứ ba
                  </h2>
                  <p>Ứng dụng chỉ sử dụng các nhà cung cấp hạ tầng thiết yếu sau:</p>
                  <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                      <strong>Supabase:</strong> Để lưu trữ cơ sở dữ liệu PostgreSQL, đồng bộ thời
                      gian thực và lưu trữ hình ảnh.
                    </li>
                    <li>
                      <strong>Google Fonts:</strong> Để tải phông chữ hiển thị (Playfair Display và
                      Plus Jakarta Sans).
                    </li>
                  </ul>
                </section>

                <section className="space-y-2.5">
                  <h2 className="font-serif text-lg font-semibold text-[#1F1A17]">
                    6. Quyền của người dùng và xóa dữ liệu
                  </h2>
                  <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                      Bạn có thể bấm trực tiếp vào ảnh để phóng to và xóa ảnh khỏi album bất kỳ lúc
                      nào.
                    </li>
                    <li>
                      Bạn có thể xóa dữ liệu trình duyệt cục bộ (localStorage) trong cài đặt trình
                      duyệt để đặt lại mã khách ẩn danh và trạng thái hướng dẫn.
                    </li>
                    <li>
                      Để yêu cầu gỡ bỏ dữ liệu hoặc hỗ trợ khẩn cấp, vui lòng liên hệ qua email bên
                      dưới.
                    </li>
                  </ul>
                </section>

                <section className="space-y-2.5">
                  <h2 className="font-serif text-lg font-semibold text-[#1F1A17]">
                    7. Quyền riêng tư của trẻ em
                  </h2>
                  <p>
                    Ứng dụng không hướng tới việc thu thập thông tin cá nhân trực tiếp từ trẻ em
                    dưới 13 tuổi. Nếu bạn là phụ huynh hoặc người giám hộ và phát hiện có dữ liệu
                    chưa được phép, vui lòng liên hệ với chúng tôi để được gỡ bỏ kịp thời.
                  </p>
                </section>

                <section className="space-y-2.5">
                  <h2 className="font-serif text-lg font-semibold text-[#1F1A17]">
                    8. Thay đổi chính sách & Liên hệ
                  </h2>
                  <p>
                    Chính sách bảo mật này có thể được cập nhật khi ứng dụng bổ sung tính năng mới.
                    Ngày cập nhật gần nhất sẽ luôn được hiển thị ở đầu trang.
                  </p>
                  <p>
                    Mọi câu hỏi hoặc yêu cầu liên quan đến quyền riêng tư và dữ liệu cá nhân, vui
                    lòng liên hệ:{' '}
                    <a
                      href={`mailto:${CONTACT_EMAIL}`}
                      className="font-medium text-[#991B1B] underline underline-offset-2 hover:text-[#7F1D1D]"
                    >
                      {CONTACT_EMAIL}
                    </a>
                    .
                  </p>
                </section>
              </div>
            ) : (
              <div className="space-y-7 text-sm leading-relaxed text-[#352E28]">
                <header className="border-b border-[#D8CBB4]/80 pb-5">
                  <p className="text-xs font-semibold tracking-wide text-[#991B1B]">
                    Terms of Service · Ký Ức Giáng Sinh
                  </p>
                  <h1 className="mt-1.5 font-serif text-2xl sm:text-3xl font-semibold text-[#1F1A17]">
                    Điều khoản dịch vụ
                  </h1>
                  <p className="mt-2 text-xs text-[#6B5D52]">
                    Cập nhật lần cuối: {LAST_UPDATED_LABEL}
                  </p>
                </header>

                <section className="space-y-2.5">
                  <h2 className="font-serif text-lg font-semibold text-[#1F1A17]">
                    1. Chấp nhận điều khoản
                  </h2>
                  <p>
                    Khi truy cập hoặc sử dụng ứng dụng web <strong>Ký Ức Giáng Sinh</strong>, bạn
                    đồng ý tuân thủ các Điều khoản dịch vụ này cũng như{' '}
                    <a
                      href="/privacy"
                      onClick={(e) => {
                        e.preventDefault();
                        onNavigate('privacy');
                      }}
                      className="font-medium text-[#991B1B] underline underline-offset-2 hover:text-[#7F1D1D]"
                    >
                      Chính sách bảo mật
                    </a>
                    . Nếu bạn không đồng ý với bất kỳ điều khoản nào, vui lòng ngừng sử dụng dịch
                    vụ.
                  </p>
                </section>

                <section className="space-y-2.5">
                  <h2 className="font-serif text-lg font-semibold text-[#1F1A17]">
                    2. Mô tả dịch vụ
                  </h2>
                  <p>
                    <strong>Ký Ức Giáng Sinh</strong> cung cấp không gian photobook trực tuyến cho
                    phép mọi người lật xem trang sách, tải một hoặc nhiều ảnh kỷ niệm cùng lúc, kéo
                    thả sắp xếp khung ảnh và đồng sáng tác văn bản trực tiếp trên nền trang theo
                    thời gian thực mà không cần đăng nhập.
                  </p>
                </section>

                <section className="space-y-2.5">
                  <h2 className="font-serif text-lg font-semibold text-[#1F1A17]">
                    3. Quyền truy cập cộng tác mở
                  </h2>
                  <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                      Mọi người truy cập đường dẫn album đều có thể xem, tải ảnh, di chuyển vị trí
                      ảnh, xóa ảnh và chỉnh sửa văn bản trực tiếp trên các trang chung.
                    </li>
                    <li>
                      Vì không gian này không yêu cầu đăng nhập, vui lòng chỉ chia sẻ đường dẫn
                      album cho gia đình, bạn bè hoặc nhóm cộng tác đáng tin cậy.
                    </li>
                  </ul>
                </section>

                <section className="space-y-2.5">
                  <h2 className="font-serif text-lg font-semibold text-[#1F1A17]">
                    4. Quy tắc nội dung người dùng
                  </h2>
                  <p>
                    Bạn giữ quyền sở hữu đối với hình ảnh và nội dung do mình tạo ra, nhưng khi
                    đăng tải lên album chung, bạn cấp cho ứng dụng quyền lưu trữ và hiển thị công
                    khai nội dung đó trong khuôn khổ trang photobook. Bạn cam kết{' '}
                    <strong>không</strong> tải lên hoặc chia sẻ:
                  </p>
                  <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                      Nội dung vi phạm pháp luật, kích động thù ghét, bạo lực, quấy rối hoặc xúc
                      phạm người khác.
                    </li>
                    <li>Hình ảnh nhạy cảm, phản cảm hoặc chứa thông tin riêng tư của bên thứ ba chưa được phép.</li>
                    <li>
                      Nội dung vi phạm bản quyền, thương hiệu hoặc quyền sở hữu trí tuệ của người
                      khác.
                    </li>
                    <li>Mã độc, liên kết lừa đảo hoặc tệp giả mạo nhằm phá hoại hệ thống.</li>
                  </ul>
                </section>

                <section className="space-y-2.5">
                  <h2 className="font-serif text-lg font-semibold text-[#1F1A17]">
                    5. Kiểm duyệt và quản trị album
                  </h2>
                  <p>
                    Vì đây là không gian cộng tác chung, quản trị viên có quyền chỉnh sửa, gỡ bỏ
                    hình ảnh hoặc văn bản vi phạm quy tắc cộng đồng, hoặc khôi phục album về trạng
                    thái mặc định khi cần thiết để đảm bảo trải nghiệm chung an toàn và lành mạnh.
                  </p>
                </section>

                <section className="space-y-2.5">
                  <h2 className="font-serif text-lg font-semibold text-[#1F1A17]">
                    6. Giới hạn trách nhiệm
                  </h2>
                  <p>
                    Dịch vụ được cung cấp theo hiện trạng (<em>“as is”</em>) cho mục đích lưu giữ
                    kỷ niệm và giải trí cộng đồng. Dù chúng tôi luôn cố gắng duy trì hoạt động ổn
                    định, chúng tôi không đảm bảo ứng dụng luôn không bị gián đoạn hoặc không xảy
                    ra mất mát dữ liệu ngoài ý muốn. Vui lòng giữ bản sao gốc của các bức ảnh quan
                    trọng trên thiết bị của bạn.
                  </p>
                </section>

                <section className="space-y-2.5">
                  <h2 className="font-serif text-lg font-semibold text-[#1F1A17]">
                    7. Thay đổi điều khoản & Liên hệ
                  </h2>
                  <p>
                    Chúng tôi có thể cập nhật Điều khoản dịch vụ theo thời gian để phù hợp với sự
                    phát triển của ứng dụng. Việc bạn tiếp tục sử dụng dịch vụ sau khi điều khoản
                    được cập nhật đồng nghĩa với việc bạn chấp nhận nội dung mới.
                  </p>
                  <p>
                    Nếu bạn có thắc mắc hoặc cần báo cáo nội dung vi phạm, vui lòng liên hệ:{' '}
                    <a
                      href={`mailto:${CONTACT_EMAIL}`}
                      className="font-medium text-[#991B1B] underline underline-offset-2 hover:text-[#7F1D1D]"
                    >
                      {CONTACT_EMAIL}
                    </a>
                    .
                  </p>
                </section>
              </div>
            )}
          </article>
        </main>

        {/* Quiet Editorial Footer */}
        <footer className="relative z-20 mx-auto w-full max-w-4xl px-2 md:px-4 py-5 border-t border-[#1F1A17]/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#5C5147]">
          <p>Ký Ức Giáng Sinh · Photobook lưu giữ khoảnh khắc & lời chúc an lành.</p>
          <div className="flex items-center gap-4">
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('privacy');
              }}
              className={`hover:text-[#991B1B] transition-colors ${
                isPrivacy ? 'font-medium text-[#991B1B]' : ''
              }`}
            >
              Chính sách bảo mật
            </a>
            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('terms');
              }}
              className={`hover:text-[#991B1B] transition-colors ${
                !isPrivacy ? 'font-medium text-[#991B1B]' : ''
              }`}
            >
              Điều khoản dịch vụ
            </a>
          </div>
        </footer>
      </div>
    </div>
  );
}
