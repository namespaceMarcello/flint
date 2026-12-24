# A small shop that is already talking, and the bot. Prints the bot's key.

abort "Campfire already has people in it" if User.any?

# Nobody types these: start.mjs signs the person in with a link.
password = -> { SecureRandom.base58(24) }

person = FirstRun.create!(name: ENV.fetch("PERSON"), email_address: "person@example.com", password: password.call)
bruno, carla = %w[ Bruno Carla ].map do |name|
  User.create!(name:, email_address: "#{name.downcase}@example.com", password: password.call)
end
flint = User.create_bot!(name: "Flint", webhook_url: ENV.fetch("WEBHOOK_URL"))

Account.first.update!(name: "The Workshop")

discuss = ->(name, *lines) do
  room = Rooms::Open.create_for({ name:, creator: person }, users: [ person, bruno, carla, flint ])
  lines.each.with_index do |(who, body), index|
    at = (lines.size - index).minutes.ago
    room.messages.create!(creator: who, body:, client_message_id: SecureRandom.uuid, created_at: at, updated_at: at)
  end
end

discuss.call "Website",
  [ carla, "Three customers wrote yesterday that the contact form sends nothing" ],
  [ bruno, "I looked into it: the mail server refuses attachments over 10 MB, and the form doesn't say a word" ],
  [ carla, "Then let's show a clear error, and write the limit under the field" ],
  [ bruno, "OK, the limit stays at 10 MB. We can see about raising it on the server later" ]

discuss.call "Shipping",
  [ bruno, "From January the courier costs us $1 more per parcel" ],
  [ carla, "If we raise the shipping price we lose the small orders" ],
  [ bruno, "Let's raise the free shipping threshold instead, from $40 to $50. That way we break even" ],
  [ carla, "Agreed: free over $50, starting January 7. Below that it stays at $5" ]

Room.original.messages.create!(creator: flint, client_message_id: SecureRandom.uuid, body: <<~HTML)
  <p>Hi, I'm Flint. I look things up in the handbook (Writebook) and on the boards (Fizzy), and I turn a discussion into a card or a page.</p>
  <p>To call me just say my name, anywhere in your message. If 👀 shows up on it, I heard you. Try this:</p>
  <ul>
    <li>in this room: “flint, what does the handbook say about refunds?”</li>
    <li>in Website: “open a card from this discussion, flint”</li>
    <li>in Shipping: “flint, write the decision down in the handbook”</li>
  </ul>
  <p>Before I write anything I show you the text and wait for your “yes”: right after a question of mine you don't need my name.</p>
HTML

puts flint.bot_key
