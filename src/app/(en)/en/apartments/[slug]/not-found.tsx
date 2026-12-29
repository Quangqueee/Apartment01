import Link from "next/link";
import { Home, Search, SearchX } from "lucide-react";
import Header from "@/components/header";
import Footer from "@/components/footer";

export default function EnApartmentNotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-gray-50/50">
      <Header />
      <main className="flex flex-1 flex-col items-center justify-center px-6 py-20">
        <div className="w-full max-w-lg rounded-[2rem] border border-gray-100 bg-white p-8 text-center shadow-[0_8px_30px_rgb(0,0,0,0.04)] sm:p-10 md:p-12">
          <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full border border-gray-100 bg-gray-50">
            <SearchX className="h-9 w-9 text-gray-400" strokeWidth={1.5} />
          </div>

          <h1 className="mb-3 font-headline text-2xl font-bold tracking-tight text-gray-900 md:text-3xl">
            Apartment not found
          </h1>

          <p className="mb-8 text-[15px] leading-relaxed text-gray-500 md:text-base">
            Sorry, the apartment listing you are looking for does not exist, has
            been rented, or was recently removed from{" "}
            <strong>Hanoi Residences</strong>.
          </p>

          <div className="flex flex-col justify-center gap-3 sm:flex-row">
            <Link
              href="/en/search?available=now"
              className="flex items-center justify-center gap-2 rounded-xl bg-gray-900 px-6 py-3.5 font-semibold text-white shadow-sm transition-all hover:bg-primary active:scale-95"
            >
              <Search className="h-4 w-4" />
              Available units
            </Link>

            <Link
              href="/en/search"
              className="flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-5 py-3.5 font-semibold text-gray-700 transition-all hover:bg-gray-50 active:scale-95"
            >
              Search apartments
            </Link>

            <Link
              href="/en"
              className="flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-5 py-3.5 font-semibold text-gray-700 transition-all hover:bg-gray-50 active:scale-95"
            >
              <Home className="h-4 w-4" />
              Home
            </Link>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
