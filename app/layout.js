import './globals.css';

export const metadata = {
  title: 'Alumnx Guide',
  description: 'Ask about Alumnx programs, upload a resume, get matched jobs from Alumnx Jobs.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
