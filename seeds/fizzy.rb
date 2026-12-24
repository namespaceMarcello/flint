# Two boards with something on them, and the bot as a member. Prints the bot's two tokens: one reads, one writes.

abort "Fizzy already has an account" if Account.any?

identity = Identity.create!(email_address: "person@example.com")
account = Account.create_with_owner(account: { name: "The Workshop" }, owner: { name: ENV.fetch("PERSON"), identity: })
person = account.users.find_by!(role: :owner)

flint = Identity.create!(email_address: "flint@example.com")
account.users.create!(name: "Flint", identity: flint, role: :member, verified_at: Time.current)

Current.account = account
Current.session = identity.sessions.create!

{ "Website" => [ "Retake the product photos", "Translate the contact page" ],
  "Shop" => [ "Order more small boxes" ] }.each do |name, cards|
  board = Board.create!(name:, creator: person, all_access: true)
  cards.each { |title| board.cards.create!(title:, creator: person, status: :published) }
end

%i[ read write ].each do |permission|
  token = flint.access_tokens.create!(description: "Flint, #{permission}", permission:, oauth_client: Oauth::Client.personal_access_issuer)
  puts token.raw_token
end
