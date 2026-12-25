// Static information pages shown in the hub: About, Terms & Conditions and
// Privacy Policy. They are plain views (like the Guide) switched by the
// footer links in `hub.tsx`.
import type { ReactNode } from "react";

// Shown in the legal pages. Replace with the real contact address before
// the site is promoted publicly, e.g. "support@yourdomain.com".
const CONTACT = "the site owner through the contact details published for this site";

function Doc({
  title,
  updated,
  lead,
  children,
}: {
  title: string;
  updated?: string;
  lead: ReactNode;
  children: ReactNode;
}) {
  return (
    <article className="legal">
      <h2>
        <i />
        {title}
      </h2>
      {updated && <p className="legalMeta">Last updated: {updated}</p>}
      <p className="legalLead">{lead}</p>
      {children}
    </article>
  );
}

export function About({ start, tools }: { start: () => void; tools: () => void }) {
  return (
    <Doc
      title="About Dropzone"
      lead="Dropzone is a free training hub for PUBG Mobile and BGMI squads. It brings the planning, communication and review steps that usually live in chat apps and notebooks into one place that works on a phone, tablet or computer."
    >
      <h3>Why Dropzone exists</h3>
      <p>
        Winning a match is rarely about one player. Squads that land together,
        rotate early, talk through the plan and learn from their losses improve
        faster than squads that improvise every round. Those habits are hard to
        build when your map notes are screenshots, your strategy is buried in a
        group chat and your match results are never written down.
      </p>
      <p>
        Dropzone gives every squad, from first-time friends to serious
        scrim teams, the same simple tools to plan ahead and review afterwards.
        No download, no subscription, no ads.
      </p>
      <h3>What you can do here</h3>
      <ul>
        <li>
          <strong>Map Planner</strong>: pick a map from Erangel, Miramar,
          Sanhok and the rest of the rotation, then draw drop spots, rotation
          routes, zones, lines, shapes and squad markers. When you open the
          planner from a team, everyone in the squad edits the same plan live
          and can talk over voice while you do it.
        </li>
        <li>
          <strong>Team Discussion</strong>: create a squad or join one with a
          code, post on the shared board, chat in real time and start a plan
          together.
        </li>
        <li>
          <strong>Replay Review</strong>: open a clip from your own device,
          pause on the moments that mattered and write timestamped notes on
          what to keep and what to change next time. Your video stays on your
          device.
        </li>
        <li>
          <strong>Stat Tracker</strong>: log your placements, eliminations and
          damage match by match and compare each game against your own
          averages.
        </li>
      </ul>
      <h3>Free to use, saved when you sign in</h3>
      <p>
        You can try every tool as a guest. Create a free account with an email
        and password when you want your plans, stats and notes saved to your
        library and available on your other devices. Your library is private:
        only you can open your saved work, apart from the squad plan and chat
        you share with your own team.
      </p>
      <h3>Built for squads</h3>
      <p>
        The features that make Dropzone different are the shared ones. A
        squad leader creates a team and shares the invite code, everyone joins
        the board, and from then on the squad has one plan, one chat and one
        voice channel instead of five different screenshots.
      </p>
      <h3>Independence</h3>
      <p>
        Dropzone is an independent fan project. It is not affiliated with,
        sponsored or endorsed by Krafton, Tencent, Level Infinite, BGI or any
        other publisher or developer of PUBG Mobile, BGMI or related games.
        Game and map names are used only to describe the tools.
      </p>
      <div className="legalActions">
        <button className="primary" onClick={start}>
          Start planning
        </button>
        <button className="outlineBtn" onClick={tools}>
          Explore all tools
        </button>
      </div>
    </Doc>
  );
}

export function Terms() {
  return (
    <Doc
      title="Terms & Conditions"
      updated="23 December 2026"
      lead="These terms explain the rules for using Dropzone. By opening the site, creating an account or using any of the tools, you agree to them. If you do not agree, please do not use Dropzone."
    >
      <h3>1. What Dropzone is</h3>
      <p>
        Dropzone is a free, fan-made training hub for PUBG Mobile and BGMI
        players. It provides a Map Planner, Team Discussion boards, Replay
        Review notes, a Stat Tracker and optional voice chat for squads. It is
        not a game, and it is not affiliated with or endorsed by the game
        publishers (see section 10).
      </p>
      <h3>2. Accounts</h3>
      <ul>
        <li>
          You need an account to save work, post on Team Discussion, create or
          join a team and use squad chat or voice.
        </li>
        <li>
          Give a real email address you can access and a display name that
          does not impersonate another person or the Dropzone team.
        </li>
        <li>
          Keep your password private. You are responsible for activity that
          happens under your account. Tell us if you believe someone else has
          accessed it.
        </li>
        <li>
          You must be old enough to use online services where you live, or
          have permission from a parent or guardian. The service is not
          directed at children under 13.
        </li>
      </ul>
      <h3>3. Acceptable use</h3>
      <p>When using Dropzone, including Team Discussion, squad chat and voice, you agree not to:</p>
      <ul>
        <li>break any law, or plan or encourage cheating, hacking or game abuse;</li>
        <li>
          harass, threaten, bully or discriminate against others, or post
          content that is hateful, sexual, violent or otherwise offensive;
        </li>
        <li>
          post spam, advertising, scams, malware or links to harmful or
          pirated software;
        </li>
        <li>
          share other people&apos;s personal information without their
          permission, including in chat messages or team boards;
        </li>
        <li>
          try to access accounts, teams or data that are not yours, probe or
          overload the servers, or bypass security and rate limits;
        </li>
        <li>
          record or transmit other people&apos;s voice without their knowledge
          and consent where consent is required.
        </li>
      </ul>
      <p>
        We may remove content or suspend or close accounts that break these
        rules, and may report serious abuse to the relevant authorities.
      </p>
      <h3>4. Your content</h3>
      <p>
        You keep ownership of what you create on Dropzone: plans, stat
        entries, review notes, messages and team boards. By posting or saving
        content you give us a limited licence to store, copy and display it
        only as needed to run the service for you and the people you share it
        with. That licence ends when the content is deleted, except for backup
        copies that are removed within a reasonable time.
      </p>
      <p>
        Your saved library is private to your account. Squad plans, team chats
        and team boards are visible to the members of that team. Team
        Discussion posts are visible to signed-in players.
      </p>
      <p>
        You promise that you have the right to share anything you post or
        upload, and that it does not infringe anyone else&apos;s rights.
      </p>
      <h3>5. Voice chat</h3>
      <p>
        Voice chat connects the members of a squad directly to one another
        through your browser. Dropzone does not record calls or store their
        audio. Calls are only as private as the devices and network of the
        people in them, so behave as you would on any group call, and do not
        join calls with people you do not trust.
      </p>
      <h3>6. Replay Review and your videos</h3>
      <p>
        Clips you open in Replay Review are read from your own device by your
        browser and are never uploaded to Dropzone. Only your written notes
        and timestamps are saved with your work. You are responsible for
        having the right to view and take notes on any clip you open.
      </p>
      <h3>7. Free service, availability and changes</h3>
      <ul>
        <li>
          Dropzone is provided free of charge, &ldquo;as is&rdquo; and
          &ldquo;as available&rdquo;, without warranties of any kind.
        </li>
        <li>
          We do not promise that the service will always be available,
          uninterrupted, secure or free of errors, or that data will never be
          lost. Keep your own copies of anything important.
        </li>
        <li>
          We may add, change, limit or remove features (including voice chat
          or live squad planning) to protect the service, respond to abuse or
          improve the site. We may also close accounts that break these terms.
        </li>
        <li>
          You can stop using Dropzone at any time and ask for your account and
          data to be deleted.
        </li>
      </ul>
      <h3>8. Limitation of liability</h3>
      <p>
        To the extent permitted by law, Dropzone and its owner are not liable
        for any indirect, incidental or consequential loss, or for any loss of
        data, matches, rankings, profits or goodwill, arising from your use of
        or inability to use the site. Nothing in these terms limits liability
        that cannot be limited by law.
      </p>
      <h3>9. Changes to these terms</h3>
      <p>
        We may update these terms as the service evolves. The date at the top
        shows when they were last changed. If you keep using Dropzone after a
        change, you accept the updated terms.
      </p>
      <h3>10. Trademarks and third-party content</h3>
      <p>
        PUBG MOBILE, BGMI, their logos, maps and other game content are the
        property of their respective owners. Dropzone uses game and map names
        only to describe its tools and is not affiliated with, sponsored or
        endorsed by Krafton, Tencent, Level Infinite, BGI or their partners.
      </p>
      <h3>11. Contact</h3>
      <p>
        Questions about these terms, or requests to remove content, can be
        sent to {CONTACT}.
      </p>
    </Doc>
  );
}

export function Privacy() {
  return (
    <Doc
      title="Privacy Policy"
      updated="23 December 2026"
      lead="This policy explains what information Dropzone collects, why, and what choices you have. We aim to collect as little as possible: only what is needed to run your account, save your work and connect you with your squad."
    >
      <h3>1. Information you give us</h3>
      <ul>
        <li>
          <strong>Account details</strong>: your display name, email address
          and password. Passwords are stored only as a one-way hash; nobody
          at Dropzone can read them.
        </li>
        <li>
          <strong>Your work</strong>: the plans, stat entries, replay notes
          and other items you choose to save to your library.
        </li>
        <li>
          <strong>Squad content</strong>: teams you create or join, the live
          squad plan, team chat messages and Team Discussion posts (including
          your display name and the time of posting).
        </li>
      </ul>
      <h3>2. Information collected automatically</h3>
      <ul>
        <li>
          <strong>Session data</strong>: when you sign in we store a session
          record that includes a session token, an expiry time and, where your
          browser sends it, your IP address and browser user-agent. This is
          used to keep you signed in and to protect accounts from abuse.
        </li>
        <li>
          <strong>Server logs</strong>: keeping the site online involves
          basic technical logs (such as request time, path and errors) used
          for security and troubleshooting.
        </li>
      </ul>
      <h3>3. Information kept on your own device</h3>
      <ul>
        <li>
          <strong>Theme preference</strong>: your chosen theme is stored in
          your browser&apos;s local storage so the site opens the way you like
          it. It never leaves your device.
        </li>
        <li>
          <strong>Replay clips</strong>: videos you open in Replay Review are
          read directly from your device and are never uploaded. Only the
          written notes and timestamps you add are saved.
        </li>
        <li>
          <strong>Guest work</strong>: if you use the tools without signing
          in, nothing is saved to our servers and your work is lost when you
          close or reload the page.
        </li>
      </ul>
      <h3>4. Voice chat</h3>
      <p>
        Squad voice chat uses your browser&apos;s WebRTC connection. Audio
        travels directly between the people in the call and is not recorded or
        stored by Dropzone. To set up calls, our server briefly relays
        connection details (technical session descriptions and network
        addresses) between squad members; this relay data lives only in
        memory and is discarded shortly after it is used.
      </p>
      <h3>5. How we use information</h3>
      <ul>
        <li>to create and secure your account and keep you signed in;</li>
        <li>to save, sync and display your work and squad content to you;</li>
        <li>to connect squad members in chat, shared planning and voice;</li>
        <li>
          to keep the service safe and working, for example preventing abuse
          and diagnosing faults;
        </li>
        <li>to respond when you contact us about your data or these terms.</li>
      </ul>
      <h3>6. Cookies and tracking</h3>
      <p>
        Dropzone uses only the cookies needed to keep you signed in. We do not
        use advertising cookies, and we do not run third-party analytics or
        tracking scripts.
      </p>
      <h3>7. Who can see your information</h3>
      <ul>
        <li>
          <strong>Other players</strong>: your display name, Team Discussion
          posts and team chat messages are visible to the people described in
          section 4 of the Terms. Your saved library stays private.
        </li>
        <li>
          <strong>Service providers</strong>: the site is hosted and the
          database is run by infrastructure providers who process data on our
          behalf to keep Dropzone online.
        </li>
        <li>
          <strong>Legal reasons</strong>: we may disclose information if the
          law requires it or if it is necessary to protect the safety and
          rights of users or the public.
        </li>
      </ul>
      <p>We do not sell your personal information.</p>
      <h3>8. How long we keep it</h3>
      <p>
        Account details and saved work are kept while your account is open. Squad
        chat, Team Discussion posts and team data are kept until they are
        deleted or your account is closed. Session records expire after seven
        days of inactivity. When you ask us to delete your account, we remove
        your personal data and content within a reasonable period, except
        where we must keep something to meet a legal obligation.
      </p>
      <h3>9. Security</h3>
      <p>
        We take reasonable steps to protect your information, including
        hashing passwords and restricting who can access the database. No
        online service is completely secure, so please use a unique password
        and tell us straight away if you think your account has been
        compromised.
      </p>
      <h3>10. Your choices and rights</h3>
      <p>
        Depending on where you live, you may have the right to see a copy of
        your personal data, correct it, delete it, restrict or object to its
        use, or ask for it in a portable format. You can update your name and
        profile in the app, and you can contact us at any time to make a
        request. You also have the right to complain to your local data
        protection authority.
      </p>
      <h3>11. Children</h3>
      <p>
        Dropzone is not directed at children under 13, and we do not knowingly
        collect personal information from them. If you believe a child has
        created an account, contact us and we will remove it.
      </p>
      <h3>12. Changes to this policy</h3>
      <p>
        If this policy changes, we will update the date at the top and, for
        significant changes, make it clear on the site. Please check back from
        time to time.
      </p>
      <h3>13. Contact</h3>
      <p>
        For privacy questions or requests, you can reach {CONTACT}.
      </p>
    </Doc>
  );
}
