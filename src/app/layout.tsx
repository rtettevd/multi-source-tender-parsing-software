import "@fontsource-variable/inter";
import "./globals.css";
export const metadata = {
  title: "ТендерСкан — поиск тендеров",
  description: "Локальный мониторинг закупок",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
