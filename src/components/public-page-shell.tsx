import Footer from "@/components/footer";
import Header from "@/components/header";

export function PublicPageShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-white overflow-x-clip">
      <Header />
      <div className="flex-1 overflow-x-clip">{children}</div>
      <Footer />
    </div>
  );
}
