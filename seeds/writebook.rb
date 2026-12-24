# A handbook the bot can edit. Prints a token that can only read.

abort "Writebook already has people in it" if User.any?

password = -> { SecureRandom.base58(24) }

Account.create!(name: "The Workshop")
person = User.create!(name: ENV.fetch("PERSON"), email_address: "person@example.com", password: password.call, role: :administrator)
flint = User.create!(name: "Flint", email_address: "flint@example.com", password: password.call)

book = Book.create!(title: "Handbook", author: "The Workshop")
book.update_access(editors: [ person.id, flint.id ], readers: [])

{
  "Refunds" => <<~MARKDOWN,
    # Refunds

    Customers have 30 days from delivery to ask for a refund, through the contact form.

    The refund goes back to the card used for the purchase within 14 days of the parcel reaching us. The customer pays for
    the return shipping, unless the product was faulty.
  MARKDOWN
  "Hours and time off" => <<~MARKDOWN,
    # Hours and time off

    We answer customers from 9 to 6, Monday to Friday.

    Ask for time off two weeks ahead.
  MARKDOWN
  "Decisions" => <<~MARKDOWN
    # Decisions

    ## December 3, 2026

    Parcels leave the day after the order, not the same day: the courier comes at 11 and we couldn't make it.

    ## December 12, 2026

    No Christmas discounts. Last year we sold just as much and earned less.
  MARKDOWN
}.each { |title, body| book.press Page.new(body:), title: }

puts flint.api_tokens.generate!(name: "Flint").raw_token
