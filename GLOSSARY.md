# Real Estate Brokerage

Domain glossary for the real estate brokerage management system covering agency structure, property listings, clients, and finalized property sales.

## Language

**Branch**:
A physical brokerage office operating in a specific city.

**Team**:
A sales unit within a branch, led by at most one active team lead.

**Team Lead**:
The single active agent designated to oversee a team's brokers, clients, and non-sold property listings.

**Agent**:
Any staff member employed by the brokerage, regardless of seniority or management role.
_Avoid_: Staff, employee, user

**Offboarding**:
Deactivating an agent (`is_active = 0`) while atomically reassigning their clients and non-sold properties to an active target agent, preserving historical deals and sold properties.
_Avoid_: Deleting agent, firing

**Closing Agent**:
The agent credited with completing a deal and earning the broker commission, who may differ from the listing agent or the client's assigned agent.

**Seller**:
A real estate developer or private individual who owns a property and lists it through the brokerage.
_Avoid_: Vendor, landlord, owner_developer

**Project**:
A named residential or commercial development created by a developer seller.
_Avoid_: Compound, estate

**Location**:
A normalized city and area pair used to categorize and filter properties.

**Property**:
A specific sellable unit listing offered through the brokerage; reselling the same physical unit creates a new property listing.
_Avoid_: Unit, building, physical parcel

**Primary Property**:
A property inside a developer's project with an expected delivery date.
_Avoid_: Off-plan, new build

**Resale Property**:
A secondary-market property sold independently of a developer's primary launch.
_Avoid_: Secondary, used property

**Reservation**:
A temporary hold on an available property during active buyer negotiation, prior to finalizing a deal.

**Deal**:
A finalized, irreversible sale of a single property to a client at an agreed final price.
_Avoid_: Negotiation, contract draft, transaction

**Commission**:
The database-computed `5.0%` fee on a finalized deal's `final_price`, split between the brokerage (`4.5%` agency commission) and the closing agent (`0.5%` broker commission).

**Client**:
A prospective or actual buyer managed by a single assigned agent.
_Avoid_: Buyer, customer, lead
