"use client";

export default function Footer() {
  return (
    <footer className="border-t border-[#3a3a3a] bg-[#1a1a1a] pt-16 pb-8 px-6">
      <div className="max-w-7xl mx-auto">
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-8 mb-16">
          {/* Brand */}
          <div className="col-span-2 lg:col-span-2">
            <div className="flex items-center gap-3 mb-6">
              <div className="size-6 rounded bg-[#e56a4a] flex items-center justify-center text-white">
                <span className="material-symbols-outlined text-[16px]">hub</span>
              </div>
              <h3 className="text-white text-lg font-bold">ApRouter</h3>
            </div>
            <p className="text-white/50 text-sm max-w-xs mb-6">
              The unified endpoint for AI generation. Connect, route, and manage your AI providers with ease.
            </p>
          </div>
          
          {/* Product */}
          <div className="flex flex-col gap-4">
            <h4 className="font-bold text-white">Product</h4>
            <a className="text-white/60 hover:text-[#e56a4a] text-sm transition-colors" href="#features">Features</a>
            <a className="text-white/60 hover:text-[#e56a4a] text-sm transition-colors" href="/dashboard">Dashboard</a>
          </div>
          
          {/* Resources */}
          <div className="flex flex-col gap-4">
            <h4 className="font-bold text-white">Resources</h4>
            <a className="text-white/60 hover:text-[#e56a4a] text-sm transition-colors" href="#how-it-works">How it Works</a>
            <a className="text-white/60 hover:text-[#e56a4a] text-sm transition-colors" href="/dashboard/endpoint">API Endpoint</a>
          </div>
          
          {/* Legal */}
          <div className="flex flex-col gap-4">
            <h4 className="font-bold text-white">Legal</h4>
            <span className="text-white/60 text-sm">MIT License</span>
          </div>
        </div>
        
        {/* Bottom */}
        <div className="border-t border-[#3a3a3a] pt-8 flex flex-col md:flex-row justify-between items-center gap-4">
          <p className="text-gray-600 text-sm">© {new Date().getFullYear()} ApRouter. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}

